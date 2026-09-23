#!/usr/bin/env python3
"""Report reading progress for a deep-reading workspace.

Usage:
    python3 status.py [BOOK_DIR] [--text]

    BOOK_DIR defaults to the book named by reading-notes/current-book.json,
    which is looked up in the cwd and up to 3 parent directories.

Output:
    One JSON object on stdout, or the three-line rebuild set with --text.
    Everything else goes to stderr, so stdout stays parseable.

Progress model: a unit counts as read when it has a note OR its
reading-state.json status is "done". Skipped units are counted separately --
skipping is a deliberate decision, not progress.

Real workspaces disagree on how notes are named and how manifest.json is
shaped, so this reads both rather than assuming. See the tier comments below.
"""

import json, os, re, sys

# ── note -> unit mapping ────────────────────────────────────────────

# The reliable anchor. Real note headers look like either
#   > 对应文件：`02-第一章 ....md`
#   > 对应文件：reading-chapters/06-what-is-mathematics.md
#   > 对应文件（合并阅读单元）：     followed by `> - ` bullets
ANCHOR = re.compile(r'^>\s*对应文件')
BULLET = re.compile(r'^>\s*[-*]\s')
NEGATE = re.compile(r'未纳入|排除|不含')
MDNAME = re.compile(r'(?<![\d-])(\d{1,3}-[^\s`（）()]*\.md)')

# Fallback for notes with no anchor line (ruby_compute has none):
#   ch02-meaning-of-programs.md -> 2     09-13-数据篇-notes.md -> 9..13
FILESPAN = re.compile(r'^(?:ch)?(\d{1,3})(?:-(\d{1,3}))?(?=[-\s.]|$)')
UNITNO = re.compile(r'^(\d{1,3})-')

# ── the 还没搞懂的 section ──────────────────────────────────────────

# Scoped on purpose: cc2 notes use `- [ ]` for self-check checklists under
# `## 附录 ...`, so a file-wide checkbox grep reports ~20 phantom 卡点.
OPEN_SEC = re.compile(r'^##\s*还没搞懂的(?:\s*[（(].*?[)）])?\s*$', re.M)
ANY_H2 = re.compile(r'^##\s', re.M)
CHECKBOX = re.compile(r'^\s*[-*]\s*\[([ xX])\]\s*(.+?)\s*$', re.M)

LEVEL_ROW = re.compile(r'^\|\s*`?([^|`]+?\.md)`?\s*\|\s*(🔴|🟡|🟢)\s*\|', re.M)
STRAT_TITLE = re.compile(r'^#{1,2}\s*(?:📋\s*)?《(.+?)》', re.M)


def read_text(path):
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return f.read()
    except (OSError, UnicodeDecodeError):
        return ''


def unit_number(name):
    m = UNITNO.match(name)
    return int(m.group(1)) if m else None


# ── locating the workspace ──────────────────────────────────────────

def find_book_dir():
    """cwd, or up to 3 parents, holding reading-notes/current-book.json."""
    d = os.getcwd()
    for _ in range(4):
        ptr = os.path.join(d, 'reading-notes', 'current-book.json')
        raw = read_text(ptr)
        if raw:
            try:
                rel = json.loads(raw)['bookDir']
            except (json.JSONDecodeError, KeyError):
                return None
            return os.path.normpath(os.path.join(d, rel))
        if os.path.isdir(os.path.join(d, 'reading-chapters')):
            return d
        parent = os.path.dirname(d)
        if parent == d:
            break
        d = parent
    return None


# ── units and notes ─────────────────────────────────────────────────

def load_units(book_dir):
    """Unit filenames in reading order. manifest.json is a list in most books
    but {"files": [...]} in ruby_compute and auto_ml, so accept both."""
    rc = os.path.join(book_dir, 'reading-chapters')
    entries = []
    raw = read_text(os.path.join(rc, 'manifest.json'))
    if raw:
        try:
            data = json.loads(raw)
            entries = data if isinstance(data, list) else data.get('files', [])
        except json.JSONDecodeError:
            entries = []
    files = [e['file'] for e in entries
             if isinstance(e, dict) and isinstance(e.get('file'), str)]
    if not files and os.path.isdir(rc):
        files = sorted(f for f in os.listdir(rc)
                       if f.endswith('.md') and f != 'manifest.json')
    return files


def harvest(line):
    return [os.path.basename(m.group(1)) for m in MDNAME.finditer(line.replace('`', ''))]


def by_anchor(text):
    """Unit names listed under the 对应文件 blockquote, if the note has one."""
    lines = text.splitlines()
    out = []
    for i, line in enumerate(lines):
        if not ANCHOR.match(line) or NEGATE.search(line):
            continue
        out += harvest(line)
        for nxt in lines[i + 1:]:          # the merged-note bullet list
            if not nxt.startswith('>'):
                break
            if BULLET.match(nxt) and not NEGATE.search(nxt):
                out += harvest(nxt)
        break
    return out


def by_span(note_name, num_index):
    """Numeric span in the note's own filename. `09-13-数据篇-notes.md` covers
    09-13; `ch02-....md` covers 2. Returns [] when the span hits no real unit,
    which is how whole-book notes (`reading-notes.md`) fall through."""
    m = FILESPAN.match(note_name)
    if not m:
        return []
    lo = int(m.group(1))
    hi = int(m.group(2)) if m.group(2) else lo
    return [u for n, u in sorted(num_index.items()) if lo <= n <= hi]


def collect_notes(book_dir, units, num_index):
    notes_dir = os.path.join(book_dir, 'notes')
    if not os.path.isdir(notes_dir):
        return [], []
    mapped, aggregate = [], []
    for name in sorted(os.listdir(notes_dir)):
        if not name.endswith('.md') or name == 'strategy.md' or 'feynman' in name:
            continue
        text = read_text(os.path.join(notes_dir, name))

        claimed = []
        for cand in by_anchor(text):
            if cand in units:
                claimed.append(cand)
            else:
                n = unit_number(cand)
                if n in num_index:
                    claimed.append(num_index[n])
        method = 'anchor' if claimed else None

        if not claimed:
            claimed = by_span(name, num_index)
            method = 'filename' if claimed else None

        if claimed:
            mapped.append({'file': name, 'method': method,
                           'units': sorted(set(claimed))})
        else:
            aggregate.append(name)
    return mapped, aggregate


def collect_questions(mapped, book_dir, units):
    notes_dir = os.path.join(book_dir, 'notes')
    out = []
    for entry in mapped:
        text = read_text(os.path.join(notes_dir, entry['file']))
        unit = entry['units'][0] if entry['units'] else None
        for sec in OPEN_SEC.finditer(text):
            start = sec.end()
            nxt = ANY_H2.search(text, start)
            end = nxt.start() if nxt else len(text)
            for box in CHECKBOX.finditer(text[start:end]):
                out.append({
                    'text': box.group(2),
                    'resolved': box.group(1).lower() == 'x',
                    'note': entry['file'],
                    'unit': unit,
                    'line': text.count('\n', 0, start + box.start()) + 1,
                })
    return out


# ── assembling the report ───────────────────────────────────────────

def build(book_dir):
    units = load_units(book_dir)
    num_index = {n: u for u in units if (n := unit_number(u)) is not None}

    mapped, aggregate = collect_notes(book_dir, units, num_index)
    noted = {u for m in mapped for u in m['units']}

    state = {}
    raw = read_text(os.path.join(book_dir, 'reading-state.json'))
    if raw:
        try:
            state = json.loads(raw)
        except json.JSONDecodeError:
            state = {}
    files_state = state.get('files', {}) if isinstance(state, dict) else {}

    done = {u for u, v in files_state.items()
            if isinstance(v, dict) and v.get('status') == 'done' and u in units}
    skipped = {u for u, v in files_state.items()
               if isinstance(v, dict) and v.get('status') == 'skip' and u in units}

    # Union, not "state wins": ruby_compute's state froze at 00/01 while its
    # notes run to ch09, so trusting either source alone under-reports.
    read = noted | done

    # Position: the highest unit number the reader has actually reached.
    reached = [n for u in read | skipped if (n := unit_number(u)) is not None]
    mark = max(reached) if reached else 0
    cur = state.get('currentFile') if isinstance(state, dict) else None
    if cur in read:            # only a *read* currentFile may raise the mark,
        n = unit_number(cur)   # else we'd skip past the unit being read
        if n is not None:
            mark = max(mark, n)

    pending = [u for u in units if u not in read and u not in skipped]
    ahead = [u for u in pending if (unit_number(u) or 0) > mark]
    next_unit = ahead[0] if ahead else (pending[0] if pending else None)
    gaps = [u for u in pending if (unit_number(u) or 0) <= mark]

    notes_dir = os.path.join(book_dir, 'notes')
    questions = collect_questions(mapped, book_dir, units)
    open_qs = [q for q in questions if not q['resolved']]
    resolved = [q for q in questions if q['resolved']]
    last = None
    if questions:
        newest = mapped[-1]['file'] if mapped else None
        for q in questions:
            if q['note'] == newest:
                last = q
        last = last or questions[-1]

    title, title_source = None, 'dirname'
    book_json = read_text(os.path.join(book_dir, 'book.json'))
    if book_json:
        try:
            title = json.loads(book_json).get('meta', {}).get('title')
            title_source = 'book.json'
        except json.JSONDecodeError:
            pass
    strategy = read_text(os.path.join(notes_dir, 'strategy.md'))
    if not title:
        m = STRAT_TITLE.search(strategy)
        if m:
            title, title_source = m.group(1), 'strategy.md'
    if not title:
        title = os.path.basename(book_dir.rstrip('/'))

    levels = {m.group(1): m.group(2) for m in LEVEL_ROW.finditer(strategy)}

    return {
        'bookDir': book_dir,
        'title': title,
        'titleSource': title_source,
        'unitCount': len(units),
        'readCount': len(read),
        'skippedCount': len(skipped),
        'progress': f'{len(read)}/{len(units)}',
        'percent': round(100 * len(read) / len(units)) if units else 0,
        'complete': bool(units) and len(read) == len(units) - len(skipped),
        'sources': [s for s, on in (('notes', noted), ('state', done)) if on],
        'noteMode': ('aggregate' if aggregate and not mapped
                     else 'mixed' if aggregate else 'per-unit'),
        'currentFile': cur,
        'nextUnit': next_unit,
        'nextUnitTitle': next((m['title'] for m in load_manifest_titles(book_dir)
                               if m['file'] == next_unit), None),
        'nextUnitLevel': levels.get(next_unit),
        'gaps': gaps,
        'aggregateNotes': aggregate,
        'readButUnnoted': [u for u in units if u in read and u not in noted],
        'openQuestions': open_qs,
        'openCount': len(open_qs),
        'resolvedCount': len(resolved),
        'lastQuestion': last,
        'notes': mapped,
    }


_TITLES = {}


def load_manifest_titles(book_dir):
    key = os.path.normpath(book_dir)
    if key not in _TITLES:
        rc = os.path.join(book_dir, 'reading-chapters', 'manifest.json')
        try:
            data = json.loads(read_text(rc))
            entries = data if isinstance(data, list) else data.get('files', [])
        except (json.JSONDecodeError, AttributeError):
            entries = []
        _TITLES[key] = [e for e in entries if isinstance(e, dict) and 'file' in e]
    return _TITLES[key]


# ── rendering ───────────────────────────────────────────────────────

def render_text(r):
    line1 = f"📖 《{r['title']}》· {r['progress']} 已读"
    if r['skippedCount']:
        line1 += f"（{r['skippedCount']} 个已跳读）"
    if r['complete']:
        line1 += ' · 全书读完'

    out = [line1]
    if r['nextUnit']:
        out.append(f"▶︎ 下一个：{r['nextUnit']}")
    if r['aggregateNotes'] and r['noteMode'] == 'aggregate':
        out.append(f"⚠️ 只有整本笔记（{', '.join(r['aggregateNotes'])}），单元进度不可知")

    if r['openCount']:
        newest = max(r['openQuestions'], key=lambda q: q['line'])
        out.append(f"🕳 未解决：{r['openCount']} 条（最近：「{newest['text'][:60]}」"
                   f"← {newest['note']}）")
    else:
        out.append('🕳 未解决：0 条')

    last = r['lastQuestion']
    if last is None:
        out.append('↩︎ 上次追问：无记录')
    else:
        out.append(f"↩︎ 上次追问：{'已答' if last['resolved'] else '未答'} ·「{last['text'][:60]}」")

    if r['readButUnnoted']:
        out.append(f"📝 {len(r['readButUnnoted'])} 个单元读过未记笔记")

    return '\n'.join(out)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    as_text = '--text' in sys.argv[1:]

    if args:
        book_dir = os.path.abspath(args[0])
        if not os.path.isdir(book_dir):
            print(f'error: 不是目录：{book_dir}', file=sys.stderr)
            return 2
    else:
        book_dir = find_book_dir()
        if not book_dir:
            print('error: 未找到阅读工作区——当前目录和上 3 层都没有 '
                  'reading-notes/current-book.json', file=sys.stderr)
            return 2

    report = build(book_dir)
    if as_text:
        print(render_text(report))
    else:
        json.dump(report, sys.stdout, ensure_ascii=False, indent=2)
        print()
    return 0


if __name__ == '__main__':
    sys.exit(main())
