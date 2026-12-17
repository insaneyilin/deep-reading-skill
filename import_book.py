"""Create a portable, local Markdown reading workspace from one EPUB."""
import argparse
import hashlib
import json
import posixpath
import re
import shutil
import tempfile
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile

from bs4 import BeautifulSoup
from lxml import etree as ET
from markdownify import MarkdownConverter


def digest(data):
    return 'sha256:' + hashlib.sha256(data).hexdigest()


def xml(data):
    return ET.fromstring(data, ET.XMLParser(resolve_entities=False, no_network=True))


def resolve(base, ref):
    url = urlsplit(ref)
    if url.scheme or url.netloc:
        return None, ''
    path = posixpath.normpath(posixpath.join(posixpath.dirname(base), unquote(url.path))) if url.path else base
    if path.startswith(('/', '../')) or '\\' in path or path == '..':
        raise ValueError(f'Invalid EPUB path: {ref}')
    return path, unquote(url.fragment)


def navigation(z, items, warnings):
    def branch(node, base, nav):
        result = []
        for entry in node.findall('{*}li' if nav else '{*}navPoint'):
            label = entry.find('{*}a' if nav else '{*}navLabel')
            if label is None and nav:
                label = entry.find('{*}span')
            dest = label if nav else entry.find('{*}content')
            ref = dest.get('href' if nav else 'src') if dest is not None else None
            path, fragment = resolve(base, ref) if ref else (None, '')
            sub = entry.find('{*}ol') if nav else entry
            title = ' '.join(''.join(label.itertext()).split()) if label is not None else 'Untitled'
            result.append(dict(title=title, resource=path, anchor=fragment,
                               children=branch(sub, base, nav) if sub is not None else []))
        return result

    for nav in (True, False):
        for path, item in items.values():
            if nav:
                if 'nav' not in item.get('properties', '').split():
                    continue
                root = xml(z.read(path))
                node = next((n.find('{*}ol') for n in root.iter('{*}nav')
                             if 'toc' in n.get('{http://www.idpf.org/2007/ops}type', '').split()), None)
            elif item.get('media-type') == 'application/x-dtbncx+xml':
                node = xml(z.read(path)).find('{*}navMap')
            else:
                continue
            if node is not None:
                return branch(node, path, nav)
    warnings.append('No navigation document; using spine order.')
    return []


def fenced(raw):
    fence = '`' * max([3] + [len(run) + 1 for run in re.findall(r'`+', raw)])
    return f'{fence}\n{raw}\n{fence}'


def convert(z, name, files, out, assets, warnings):
    tree = xml(z.read(name))
    body = tree.find('{*}body')
    if body is None:
        raise ValueError(f'Missing body: {name}')
    # Preserve whitespace-only text nodes that a second HTML parser can collapse.
    token = 'DR' + hashlib.sha256(z.read(name)).hexdigest()[:16]
    snippets = []
    for pre in body.iter('{*}pre'):
        raw = ''.join(pre.itertext()).strip('\n')
        for child in list(pre):
            pre.remove(child)
        pre.text = f'{token}PRE{len(snippets)}X'
        snippets.append(fenced(raw))
    soup = BeautifulSoup(ET.tostring(body, encoding='unicode'), 'xml')
    for tag in soup.find_all(['script', 'style', 'iframe', 'object']):
        tag.decompose()
    for tag in soup.find_all(['math', 'svg', 'audio', 'video']):
        warnings.append(f'{name}: verify {tag.name} against original')
    for img in soup.find_all('img'):
        src, _ = resolve(name, img.get('src', ''))
        if not src or src not in z.NameToInfo or PurePosixPath(src).suffix.lower() not in {'.jpg','.jpeg','.gif','.png','.webp'}:
            warnings.append(f'{name}: unavailable image {img.get("src")}')
            img.replace_with('[Image: ' + img.get('alt', '') + ']')
            continue
        if src not in assets:
            assets[src] = f'assets/{len(assets)+1:04}{PurePosixPath(src).suffix.lower()}'
            (out / assets[src]).write_bytes(z.read(src))
        img['src'] = assets[src]
    for link in soup.find_all('a', href=True):
        href = link['href']
        target, fragment = resolve(name, href)
        if target in files:
            link['href'] = files[target] + ('#' + fragment if fragment else '')
        elif target or urlsplit(href).scheme not in ('http', 'https', 'mailto'):
            warnings.append(f'{name}: omitted link {href}')
            del link['href']
    markers = []
    for node in soup.find_all(id=True):
        if node.find_parent('pre'):
            continue
        marker = f'{token}ANCHOR{len(markers)}X'
        markers.append(node['id'])
        node.insert_before(marker)
    text = MarkdownConverter(heading_style='ATX', table_infer_header=False, sub_symbol='~', sup_symbol='^').convert_soup(soup).strip()
    text = re.sub(r'```\n' + token + r'PRE(\d+)X\n```', lambda m: snippets[int(m[1])], text)
    if token + 'PRE' in text:
        raise ValueError(f'Unsupported nested code layout: {name}')
    anchors = {}
    line = 1
    result = []
    for row in text.split('\n'):
        def capture(match):
            anchors[markers[int(match[1])]] = line
            return ''
        clean = re.sub(token + r'ANCHOR(\d+)X', capture, row)
        result.append(clean)
        line += 1
    text = '\n'.join(result) + '\n'
    for snippet in snippets:
        if snippet not in text:
            raise ValueError(f'Code block changed in {name}')
    for key, number in anchors.items():
        while number < len(result) and not result[number - 1].strip():
            number += 1
        anchors[key] = number
    title = tree.findtext('{*}head/{*}title') or PurePosixPath(name).stem
    return text, dict(title=' '.join(title.split()), anchors=anchors, codeBlocks=len(soup.find_all('pre')),
                      tables=len(soup.find_all('table')), revision=digest(text.encode()))


def companion_index(folder, root):
    result = []
    for src in sorted(folder.rglob('*.py')):
        if not src.is_file() or src.is_symlink() or not src.resolve().is_relative_to(folder.resolve()):
            continue
        path = Path('companion') / src.relative_to(folder)
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        data = src.read_bytes()
        (root / path).write_bytes(data)
        defs = [{'name': m[1], 'line': i} for i, row in enumerate(data.decode('utf8','replace').splitlines(),1)
                if (m := re.match(r'^\s*(?:def|class)\s+(\w+)', row))]
        result.append(dict(file=path.as_posix(), revision=digest(data), symbols=defs))
    return result


def build(epub, root, code):
    source = root / 'source'
    (source / 'assets').mkdir(parents=True)
    (root / 'original').mkdir()
    original = root / 'original/book.epub'
    shutil.copyfile(epub, original)
    warnings, assets, units = [], {}, []
    with ZipFile(original) as z:
        if sum(i.file_size for i in z.infolist()) > 512 * 1024**2 or len(z.NameToInfo) != len(z.infolist()):
            raise ValueError('EPUB too large or contains duplicate paths')
        opf = xml(z.read('META-INF/container.xml')).find('.//{*}rootfile').get('full-path')
        package = xml(z.read(opf))
        meta = {key:package.findtext('{*}metadata/{*}'+key) for key in ('title','creator','language','identifier','date')}
        items = {n.get('id'):(resolve(opf,n.get('href'))[0], n) for n in package.find('{*}manifest')}
        toc = navigation(z, items, warnings)
        spine = [items[n.get('idref')][0] for n in package.findall('{*}spine/{*}itemref')]
        if not spine or len(set(spine)) != len(spine):
            raise ValueError('Empty or repeated spine: inspect book manually')
        files = {name: f'{i:03}-' + re.sub(r'[^\w-]', '-', PurePosixPath(name).stem)[:70] + '.md'
                 for i, name in enumerate(spine, 1)}
        for name in spine:
            text, details = convert(z, name, files, source, assets, warnings)
            (source / files[name]).write_text(text, encoding='utf8')
            units.append(dict(resource=name, file='source/'+files[name], **details))
    by_name = {u['resource']:u for u in units}
    if not toc:
        toc = [dict(title=u['title'],resource=u['resource'],anchor='',children=[]) for u in units]
    rows = []
    def visit(nodes, depth=0):
        for node in nodes:
            unit = by_name.get(node['resource'])
            label = node['title']
            if unit:
                node['file'] = unit['file']
                node['line'] = unit['anchors'].get(node['anchor']) if node['anchor'] else 1
                if not node['line']:
                    warnings.append(f'Unresolved anchor: {label}')
                label = f"[{label}]({unit['file']}" + (f"#L{node['line']}" if node['line'] else '') + ')'
            elif node['resource']:
                warnings.append('Unresolved resource: ' + label)
            rows.append('  '*depth + '- ' + label)
            visit(node['children'],depth+1)
    visit(toc)
    companion = companion_index(code,root) if code else []
    book = dict(version=1, bookId=digest(original.read_bytes()), metadata=meta, toc=toc, units=units,
                assets=assets, companion=companion, warnings=warnings)
    (root/'book.json').write_text(json.dumps(book, ensure_ascii=False, indent=2)+'\n',encoding='utf8')
    (root/'TOC.md').write_text(f"# {meta['title']}\n\n{meta['creator']}\n\n"+'\n'.join(rows)+'\n',encoding='utf8')
    (root/'START.md').write_text(f"# {meta['title']}\n\n[原书目录](TOC.md) · [原始 EPUB](original/book.epub)\n\n"
        '先核对 book.json 的目录、来源和 warnings。按需读 source/，不要把导入计为已读。\n'
        '用 deep-read 按原书章序阅读精读稿，回查原段，批注讨论后按章整理笔记并同步保存实际讨论。熟悉的章节可直接整理。\n'
        '需要全书收尾时按 deep-read 的 BOOK.md 撰写独立或分卷永久笔记，按需另作个人阅读回顾。\n'
        'companion/ 仅为可选配套源码快照。同名函数不保证一致，不执行书中代码。\n'
        '只恢复显式保存的讨论；未见读者确认，不推断其立场或实践。\n',encoding='utf8')
    return dict(units=len(units), toc=len(rows), assets=len(assets), codeBlocks=sum(u['codeBlocks'] for u in units),
                tables=sum(u['tables'] for u in units), pythonFiles=len(companion), warnings=len(warnings))


def create(epub, dest, code=None):
    if dest.exists() or dest.is_symlink():
        raise FileExistsError(f'Refusing to overwrite {dest}')
    if code and (not code.is_dir() or dest.resolve().is_relative_to(code.resolve())):
        raise ValueError('Choose an existing code directory separate from the output')
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        root = Path(tmp) / 'book'
        stats = build(epub, root, code)
        root.rename(dest)
    return stats


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('epub',type=Path)
    parser.add_argument('dest',type=Path)
    parser.add_argument('--code',type=Path)
    args = parser.parse_args()
    print(create(args.epub,args.dest,args.code))
