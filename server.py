"""One local, disk-backed reading workspace. No CORS, no model requests."""
import argparse
import fcntl
import hashlib
import json
import mimetypes
import os
import re
import stat
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from threading import Lock
from typing import Literal
from uuid import UUID, uuid4

import uvicorn
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, PositiveInt, ValidationError, field_validator


ROOT_DOCS = {'START.md', 'overview.md', 'TOC.md'}
FOLDERS = {'source', 'guides', 'personal', 'notes', 'discussions', 'companion'}
IMAGES = {'.jpg', '.jpeg', '.png', '.gif', '.webp'}
DIR_FLAGS = os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW


def parts(path):
    names = path.split('/')
    if any(not name or name.startswith('.') or '\\' in name or ':' in name
           or not name.isprintable() for name in names):
        raise HTTPException(403, '禁止访问该路径')
    return names


def document_path(path, write=False):
    names = parts(path)
    if not write and path in ROOT_DOCS:
        return path
    section = names[0]
    suffix = '.py' if section == 'companion' else '.md'
    if (section not in FOLDERS or len(names) < 2 or not path.endswith(suffix)
            or (write and section != 'notes') or (section == 'source' and len(names) != 2)):
        raise HTTPException(403, '此文件不可访问或为只读')
    return path


@contextmanager
def directory(root, names, create=False):
    """Pin each directory descriptor; never follow swapped symlinks."""
    fd = os.open(root, DIR_FLAGS)
    try:
        for name in names:
            if create:
                try:
                    os.mkdir(name, 0o700, dir_fd=fd)
                except FileExistsError:
                    pass
            child = os.open(name, DIR_FLAGS, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


def files_in(root, folder, recursive=True):
    try:
        with directory(root, parts(folder) if folder else []) as fd:
            for name in sorted(os.listdir(fd)):
                if name.startswith('.') or not name.isprintable() or ':' in name or '\\' in name:
                    continue
                path = f'{folder}/{name}' if folder else name
                info = os.stat(name, dir_fd=fd, follow_symlinks=False)
                if stat.S_ISREG(info.st_mode):
                    yield path
                elif recursive and stat.S_ISDIR(info.st_mode):
                    yield from files_in(root, path)
    except (FileNotFoundError, NotADirectoryError):
        return


def read_bytes(root, path):
    *parents, name = parts(path)
    with directory(root, parents) as fd:
        with os.fdopen(os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd), 'rb') as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                raise HTTPException(403, '不是普通文件')
            return f.read()


def normalize(text):
    return text.replace('\r\n', '\n').replace('\r', '\n')


def revision(text):
    return 'sha256:' + hashlib.sha256(text.encode()).hexdigest()


def read_object(root, path, optional=False):
    try:
        value = json.loads(read_bytes(root, path))
        if not isinstance(value, dict):
            raise ValueError
        return value
    except FileNotFoundError:
        if optional:
            return {}
        raise
    except ValueError:
        raise HTTPException(409, f'{path} 内容损坏，未修改文件') from None


@contextmanager
def write_lock(root):
    # Independent descriptors also serialize concurrent requests in one process.
    with directory(root, []) as fd:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield


def save(root, path, contents):
    *parents, name = parts(path)
    with directory(root, parents, create=True) as fd:
        try:
            info = os.stat(name, dir_fd=fd, follow_symlinks=False)
            if not stat.S_ISREG(info.st_mode):
                raise HTTPException(403, '目标不是普通文件')
        except FileNotFoundError:
            pass
        tmp = f'.{uuid4()}.tmp'
        out = os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600, dir_fd=fd)
        try:
            with os.fdopen(out, 'w', encoding='utf-8', newline='\n') as stream:
                stream.write(contents)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(tmp, name, src_dir_fd=fd, dst_dir_fd=fd)
        except BaseException:
            os.unlink(tmp, dir_fd=fd)
            raise


def save_json(root, path, data):
    save(root, path, json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + '\n')


class Body(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)
    path: str


class Note(Body):
    text: str
    revision: str | None


class Reading(Body):
    scroll: float = Field(ge=0)
    stationId: str | None = None


class Annotation(Body):
    id: UUID
    bookId: str
    kind: str
    revision: str
    start: tuple[PositiveInt, PositiveInt]
    end: tuple[PositiveInt, PositiveInt]
    exact: str = Field(min_length=1)
    prefix: str
    suffix: str
    comment: str
    updatedAt: str
    precision: Literal['exact', 'block']
    stationId: str | None = None

    @field_validator('updatedAt')
    @classmethod
    def iso_time(cls, value):
        datetime.fromisoformat(value)
        return value


class MapRecord(BaseModel):
    model_config = ConfigDict(strict=True, extra='forbid')


class Source(MapRecord):
    path: str
    line: PositiveInt
    label: str


class NextStation(MapRecord):
    id: str
    reason: str


class Update(MapRecord):
    id: str
    text: str
    discussion: str
    question: str | None = None


class Station(MapRecord):
    id: str
    title: str
    summary: str
    guide: str
    sources: list[Source]
    next: list[NextStation]
    updates: list[Update] = Field(default_factory=list)
    note: str
    notedUpdates: list[str] = Field(default_factory=list)


class ReadingMap(MapRecord):
    version: int = Field(ge=1, le=1)
    bookId: str
    title: str
    intro: list[str]
    recommended: str
    reason: str
    stations: list[Station]
    chapters: list[str] | None = Field(default=None, min_length=1)


class FinishedStation(MapRecord):
    id: str
    finished: bool


def map_path(path, prefix):
    if not document_path(path).startswith(prefix) or len(path) <= len(prefix) + 3:
        raise ValueError('地图引用路径无效')
    return path


def validate_map(raw, root, book_id):
    model = ReadingMap.model_validate_json(raw)
    if model.bookId != book_id:
        raise ValueError('地图与当前书籍不匹配')
    ids = {s.id for s in model.stations}
    if len(ids) != len(model.stations) or not all(s.strip() for s in ids):
        raise ValueError('站点 ID 重复或为空')
    if model.recommended not in ids:
        raise ValueError('推荐站点不存在')
    if model.chapters is not None:
        chapters = set(model.chapters)
        if len(chapters) != len(model.chapters) or not chapters <= ids:
            raise ValueError('章节 ID 重复或不存在')
        if model.recommended not in chapters:
            raise ValueError('阅读入口必须在章节目录内')
    if len({s.guide for s in model.stations}) != len(ids) or len({s.note for s in model.stations}) != len(ids):
        raise ValueError('站点正文和笔记路径必须分别唯一')
    lines = {}
    for station in model.stations:
        if not station.sources:
            raise ValueError('每站至少要有一个原书出处')
        map_path(station.guide, 'guides/')
        map_path(station.note, 'notes/topics/')
        if any(n.id not in ids for n in station.next):
            raise ValueError('下一站不存在')
        updates = {u.id for u in station.updates}
        if len(updates) != len(station.updates) or not all(u.strip() for u in updates):
            raise ValueError('更新 ID 重复或为空')
        if not updates.issuperset(station.notedUpdates):
            raise ValueError('笔记引用的更新不存在')
        for update in station.updates:
            read_bytes(root, map_path(update.discussion, 'discussions/'))
        for source in station.sources:
            path = map_path(source.path, 'source/')
            if path not in lines:
                text = normalize(read_bytes(root, path).decode('utf8'))
                lines[path] = text.removesuffix('\n').split('\n') if text else []
            if source.line > len(lines[path]):
                raise ValueError('原书引用行号越界')
    return model.model_dump(exclude_unset=True, exclude_none=True)


def has_content(root, path):
    try:
        return bool(read_bytes(root, path).decode('utf8').strip())
    except (OSError, HTTPException, UnicodeError):
        return False


def finished_ids(state):
    ids = state.get('finishedStations', [])
    if not isinstance(ids, list) or not all(isinstance(s, str) for s in ids):
        raise HTTPException(409, '已读站点记录损坏，未修改文件')
    return list(dict.fromkeys(ids))


def create_app(workspace, dist=None):
    root = Path(workspace).absolute()
    frontend = Path(dist) if dist is not None else Path(__file__).with_name('dist')
    book = read_object(root, 'book.json')
    units = {item['file']: item for item in book.get('units', [])}
    meta = book.get('metadata', {})
    book_id = book['bookId']
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    map_lock = Lock()
    last_valid = None

    def load_map():
        # Serialize reloads so a stale, slower read cannot replace a newer valid map.
        nonlocal last_valid
        with map_lock:
            try:
                raw = read_bytes(root, 'map.json')
            except FileNotFoundError:
                return None, None
            except (OSError, HTTPException):
                return last_valid, '无法读取阅读地图'
            try:
                last_valid = validate_map(raw, root, book_id)
            except ValidationError as exc:
                field = '.'.join(map(str, exc.errors(include_input=False)[0]['loc']))
                return last_valid, '地图格式错误：' + (field or 'map.json')
            except (OSError, HTTPException, UnicodeError):
                return last_valid, '地图引用的原文或讨论不存在或不可读'
            except ValueError as exc:
                return last_valid, str(exc)
            return last_valid, None

    @app.middleware('http')
    async def local_only(request: Request, call_next):
        h = request.headers
        host = h.get('host', '')
        if not re.fullmatch(r'(127\.0\.0\.1|localhost)(:\d{1,5})?', host):
            return JSONResponse({'detail':'只允许本机访问'}, 403)
        if request.method not in {'GET', 'HEAD'}:
            origin = f'{request.url.scheme}://{host}'
            if (h.get('x-deep-read') != '1' or h.get('origin', origin) != origin or
                    h.get('sec-fetch-site', 'same-origin') not in {'same-origin', 'none'} or
                    h.get('content-type','').split(';')[0].strip().lower() != 'application/json'):
                return JSONResponse({'detail':'只允许同源 JSON 写入'}, 403)
        response = await call_next(request)
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Cross-Origin-Resource-Policy'] = 'same-origin'
        response.headers['X-Frame-Options'] = 'DENY'
        if request.url.path.startswith('/api/'):
            response.headers['Cache-Control'] = 'no-store'
        return response

    @app.exception_handler(OSError)
    async def filesystem_error(request, exc):
        if isinstance(exc, FileNotFoundError):
            return JSONResponse({'detail':'文件不存在'}, 404)
        return JSONResponse({'detail':'文件无法访问，检查权限和路径'}, 403)

    def file_info(path, text):
        rev = revision(text)
        unit = units.get(path, {})
        anchors = unit.get('anchors', {}) if unit.get('revision', rev) == rev else {}
        return dict(path=path, text=text, revision=rev, anchors=anchors)

    @app.get('/api/file')
    def read_file(path: str):
        data = read_bytes(root, document_path(path))
        return file_info(path, normalize(data.decode('utf8', errors='replace')))

    @app.put('/api/file')
    def write_note(note: Note):
        path = document_path(note.path, write=True)
        with write_lock(root):
            try:
                current = read_file(path)['revision']
            except FileNotFoundError:
                current = None
            if current != note.revision:
                raise HTTPException(409, '笔记已更改，请保留草稿并重新读取')
            text = normalize(note.text)
            save(root, path, text)
            return file_info(path, text)

    @app.get('/api/asset')
    def image(path: str):
        if parts(path)[:2] != ['source','assets'] or Path(path).suffix.lower() not in IMAGES:
            raise HTTPException(403, '只支持书内图片')
        return Response(read_bytes(root, path), media_type=mimetypes.guess_type(path)[0])

    @app.put('/api/reading')
    def write_reading(position: Reading):
        with write_lock(root):
            read_bytes(root, document_path(position.path))
            state = read_object(root, 'reading.json', optional=True)
            data = position.model_dump(exclude_none=True)
            state.pop('stationId', None)
            state.update(data)
            save_json(root, 'reading.json', state)
            return data

    @app.put('/api/station')
    def write_station(change: FinishedStation):
        with write_lock(root):
            current, _ = load_map()
            if not current or not any(s['id'] == change.id for s in current['stations']):
                raise HTTPException(404, '站点不存在')
            state = read_object(root, 'reading.json', optional=True)
            finished = finished_ids(state)
            if change.finished and change.id not in finished:
                finished.append(change.id)
            elif not change.finished and change.id in finished:
                finished.remove(change.id)
            state['finishedStations'] = finished
            save_json(root, 'reading.json', state)
            return {'finished': finished}

    @app.post('/api/annotations')
    def annotate(item: Annotation):
        if item.bookId != book_id or item.end < item.start:
            raise HTTPException(422, '批注的书籍或范围错误')
        path = f'annotations/{item.id}.json'
        data = item.model_dump(mode='json', exclude_none=True)
        with write_lock(root):
            doc = read_file(item.path)
            stored = read_object(root, path, optional=True)
            if doc['revision'] != item.revision:
                # A stale selection may still receive a new comment, not a new location.
                if any(stored.get(k) != data[k] for k in data if k not in ('updatedAt','comment')):
                    raise HTTPException(409, '原文已变动，请重新定位选段')
            else:
                lines = doc['text'].split('\n')
                for line, col in (item.start, item.end):
                    if line > len(lines) or col > len(lines[line-1]) + 1:
                        raise HTTPException(422, '批注位置超出文件范围')
            save_json(root, path, data)
            return data

    @app.delete('/api/annotations/{annotation_id}')
    def remove_annotation(annotation_id: UUID):
        name = f'{annotation_id}.json'
        with write_lock(root), directory(root, ['annotations']) as fd:
            if not stat.S_ISREG(os.stat(name, dir_fd=fd, follow_symlinks=False).st_mode):
                raise HTTPException(403, '批注不是普通文件')
            os.unlink(name, dir_fd=fd)
        return {'ok': True, 'id': str(annotation_id)}

    def file_list():
        paths = set(files_in(root, '', recursive=False)) & ROOT_DOCS
        for folder in FOLDERS:
            suffix = '.py' if folder == 'companion' else '.md'
            paths.update(p for p in files_in(root, folder, recursive=folder!='source') if p.endswith(suffix))
        for path in sorted(paths):
            title = units.get(path, {}).get('title')
            if not title and path.endswith('.md'):
                first = read_bytes(root, path).decode('utf8', 'replace').lstrip().partition('\n')[0]
                if first.startswith('# '):
                    title = first[2:].strip()
            yield dict(path=path, title=title or Path(path).stem)

    def cover_path(files):
        assets = {p for p in files_in(root, 'source/assets') if Path(p).suffix.lower() in IMAGES}
        for entry in files:
            path = entry['path']
            if path.startswith('source/') and 'cover' in (path + entry['title']).lower():
                raw = read_bytes(root, path).decode('utf8', 'replace')
                for rel in re.findall(r'!\[[^\]]*\]\((assets/[^ )]+)', raw):
                    if 'source/' + rel in assets:
                        return 'source/' + rel
        for original, rel in book.get('assets', {}).items():
            if 'cover' in Path(original).stem.lower() and 'source/' + rel in assets:
                return 'source/' + rel
        return None

    @app.get('/api/book')
    def book_info():
        files = list(file_list())
        cover = cover_path(files)
        state = read_object(root, 'reading.json', optional=True)
        reading = {k: state[k] for k in ('path','scroll','stationId') if state.get(k) is not None}
        current, error = load_map()
        extra = {'map': None}
        if error:
            extra['mapError'] = error
        if current:
            # Readiness can change without an edit to the map itself.
            stations = [dict(s, ready=has_content(root, s['guide']), hasNote=has_content(root, s['note']))
                        for s in current['stations']]
            extra['map'] = dict(current, stations=stations)
            extra['finished'] = finished_ids(state)
        annotations = []
        for path in files_in(root, 'annotations', recursive=False):
            if not path.endswith('.json'):
                continue
            try:
                ann = Annotation.model_validate_json(read_bytes(root, path))
                document_path(ann.path)
                if ann.bookId == book_id and str(ann.id) == Path(path).stem:
                    annotations.append(ann.model_dump(mode='json', exclude_none=True))
            except (FileNotFoundError, ValidationError, HTTPException):
                continue
        annotations.sort(key=lambda a:a['updatedAt'])
        return dict(title=meta.get('title') or root.name, author=meta.get('creator') or '', language=meta.get('language'),
                    bookId=book_id, toc=book.get('toc', []), files=files, cover=cover,
                    reading=reading, annotations=annotations, **extra)

    @app.api_route('/{path:path}', methods=['GET','HEAD'])
    def static(path: str):
        if path.startswith('api/'):
            raise HTTPException(404, '未知 API')
        path = path or 'index.html'
        return Response(read_bytes(frontend, path), media_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')

    return app


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workspace', type=Path)
    parser.add_argument('--port', type=int, default=5217)
    options = parser.parse_args()
    uvicorn.run(create_app(options.workspace), host='127.0.0.1', port=options.port, proxy_headers=False)
