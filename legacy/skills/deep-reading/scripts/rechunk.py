#!/usr/bin/env python3
"""
Rechunk unpacked EPUB chapters into properly-sized reading units.

The unpack_epub.py script produces files at the EPUB's internal XHTML
granularity, which is often far too fine for comfortable reading.
This script detects logical chapter boundaries (from the TOC titles)
and merges small fragments into coherent reading-unit files.

Usage:
    python3 rechunk.py <unpacked_book_dir>

Input:  <book_dir>/book.json + <book_dir>/chapters/*.md
Output: <book_dir>/reading-chapters/
        ├── manifest.json              # file listing with source mapping
        ├── 01-Chapter-Title.md        # one file per logical reading unit
        └── ...
"""

import json, os, re, sys


# ── boundary detection ──────────────────────────────────────────────

CHAPTER_RE = re.compile(
    r'^第[一二三四五六七八九十\d]+[章节篇部]|'
    r'^第[一二三四五六七八九十\d]+章|'
    r'^(Chapter|Part|Section)\s+\d+'
)

SPECIAL_RE = re.compile(
    r'^◆|'
    r'^(写在前面|前言|序言|序|楔子|引子|后记|尾声|附录|跋|补遗)'
)

SKIP_RE = re.compile(
    r'^(版权信息|目录|彩插|扉页|封面|封底|书签|书摘)$'
)


def classify(title: str) -> str:
    """Classify a TOC entry as: chapter, special, content, or skip."""
    if SKIP_RE.match(title):
        return 'skip'
    if CHAPTER_RE.match(title):
        return 'chapter'
    if SPECIAL_RE.match(title):
        return 'special'
    return 'content'


def safe_filename(title: str) -> str:
    """Derive a safe filename stem from a title."""
    name = title.strip()
    name = re.sub(r'^◆\s*', '', name)
    name = name.replace('/', '-').replace('\\', '-')
    name = re.sub(r'[<>:"|?*]', '', name)
    name = name.strip('. ')
    return name or 'untitled'


def read_file(path: str) -> str:
    """Read a file, return stripped content or empty string."""
    try:
        with open(path, 'r', encoding='utf-8') as f:
            text = f.read().strip()
        return text
    except (FileNotFoundError, UnicodeDecodeError):
        return ''


def _passthrough(book_dir: str, entries: list, out_dir: str) -> list:
    """No chapter boundaries detected — copy original files as-is."""
    import shutil
    manifest = []
    src_dir = os.path.join(book_dir, 'chapters')
    for i, e in enumerate(entries):
        if e['kind'] == 'skip':
            continue
        name = safe_filename(e['title'])
        filename = f'{i + 1:02d}-{name}.md'
        src = e['path']
        dst = os.path.join(out_dir, filename)
        if os.path.exists(src):
            shutil.copy2(src, dst)
        with open(src, 'r', encoding='utf-8') as f:
            text = f.read()
        manifest.append({
            'file': filename,
            'title': e['title'],
            'sources': [e['file']],
            'chars': len(text),
        })
        print(f'  {filename:45s}  {len(text):>6d} chars  (1 src, passthrough)')
    return manifest


def rechunk(book_dir: str) -> list:
    book_json = os.path.join(book_dir, 'book.json')
    with open(book_json, 'r', encoding='utf-8') as f:
        book = json.load(f)

    chapters = book['chapters']
    src_dir = os.path.join(book_dir, 'chapters')
    out_dir = os.path.join(book_dir, 'reading-chapters')
    os.makedirs(out_dir, exist_ok=True)

    # ── pass 1: classify every entry ─────────────────────────────────
    entries = []
    for ch in chapters:
        fname = ch['file']
        path = os.path.join(src_dir, fname)
        kind = classify(ch['title'])
        entries.append({
            'kind': kind,
            'title': ch['title'],
            'file': fname,
            'path': path,
        })

    # ── pass 2: group ────────────────────────────────────────────────
    #   chapter → starts a new group (its content is the group header)
    #   special → standalone group (one file, no merging)
    #   content → attaches to the most recent chapter group
    #   skip    → dropped
    groups = []
    current = None

    for e in entries:
        if e['kind'] == 'skip':
            continue
        if e['kind'] in ('chapter', 'special'):
            if current is not None:
                groups.append(current)
            current = {'header': e, 'body': []}
        elif e['kind'] == 'content':
            if current is None:
                # stray content before any chapter — treat as standalone
                current = {'header': e, 'body': []}
            else:
                current['body'].append(e)

    if current is not None:
        groups.append(current)

    # ── safety valve: no chapter boundaries detected ──────────────────
    has_chapter = any(e['kind'] == 'chapter' for e in entries)
    if not has_chapter:
        print('  ⚠ 未检测到章节边界，保留原始文件粒度（不合并）')
        return _passthrough(book_dir, entries, out_dir)

    # ── pass 3: merge & write ────────────────────────────────────────
    manifest = []
    for i, g in enumerate(groups):
        parts = []
        sources = [g['header']['file']]

        header_text = read_file(g['header']['path'])
        if header_text:
            parts.append(header_text)

        for body_e in g['body']:
            body_text = read_file(body_e['path'])
            if body_text:
                parts.append(body_text)
            sources.append(body_e['file'])

        if not parts:
            continue

        merged = '\n\n'.join(parts) + '\n'
        name = safe_filename(g['header']['title'])
        filename = f'{i + 1:02d}-{name}.md'
        filepath = os.path.join(out_dir, filename)

        with open(filepath, 'w', encoding='utf-8') as f:
            f.write(merged)

        manifest.append({
            'file': filename,
            'title': g['header']['title'],
            'sources': sources,
            'chars': len(merged),
        })
        print(f'  {filename:45s}  {len(merged):>6d} chars  ({len(sources)} src)')

    # ── manifest ─────────────────────────────────────────────────────
    manifest_path = os.path.join(out_dir, 'manifest.json')
    with open(manifest_path, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(f'\n  {len(manifest)} reading units → {out_dir}/')
    return manifest


if __name__ == '__main__':
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    rechunk(sys.argv[1])
