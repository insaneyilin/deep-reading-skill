import hashlib
import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient

from server import create_app


HOST = 'http://127.0.0.1:5217'
HEADERS = {'Origin': HOST, 'X-Deep-Read': '1', 'Content-Type': 'application/json'}


class WorkspaceTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        self.dist = base / 'dist'
        self.dist.mkdir()
        (self.dist / 'index.html').write_text('reader')
        self.root = base / 'book'
        self.files = ['START.md', 'TOC.md', 'overview.md', 'source/ch01.md', 'source/001-cover.md', 'guides/unit.md',
                      'notes/topics/a b.md', 'discussions/q.md', 'personal/next.md', 'companion/c/a.py']
        for name in self.files + ['guides/.private/a.md', 'notes/.hidden.md', 'original/extra.md', 'private.md']:
            self.put_file(name, '# Title\n')
        self.put_file('source/ch01.md', '# A\r\n读📚书\r')
        self.put_file('source/assets/0001.jpg', 'cover')
        self.put_file('source/001-cover.md', '![test](assets/0001.jpg)')
        self.toc = [{'title':'A','file':'source/ch01.md','children':[]}]
        self.put_file('book.json', json.dumps({
            'metadata': {'title': 'Test', 'creator': 'Author'}, 'bookId': 'b1', 'toc': self.toc,
            'assets': {'a.jpg':'assets/0001.jpg'}, 'units': [{'file':'source/ch01.md','title':'A','anchors':{'a':2}}],
        }))
        self.client = TestClient(create_app(self.root, self.dist), base_url=HOST)
        self.addCleanup(self.client.close)

    def put_file(self, path, content):
        target = self.root / path
        target.parent.mkdir(exist_ok=True, parents=True)
        target.write_bytes(content.encode())

    def doc(self, path):
        return self.client.get('/api/file', params={'path':path})

    def write(self, path, text, revision=None):
        return self.client.put('/api/file', headers=HEADERS, json=dict(path=path, text=text, revision=revision))

    def test_catalog_static_and_files(self):
        book = self.client.get('/api/book').json()
        self.assertEqual(book['title'], 'Test')
        self.assertEqual(book['author'], 'Author')
        self.assertEqual(book['toc'], self.toc)
        self.assertEqual(book['reading'], {})
        self.assertEqual(book['annotations'], [])
        self.assertEqual({i['path'] for i in book['files']}, set(self.files))
        self.assertEqual(book['cover'], 'source/assets/0001.jpg')
        img = self.client.get('/api/asset', params={'path':book['cover']})
        self.assertEqual(img.content, b'cover')
        self.assertEqual(img.headers['content-type'],'image/jpeg')
        self.assertEqual(self.client.get('/').text, 'reader')
        self.assertEqual(self.client.get('/book.json').status_code, 404)
        doc = self.doc('source/ch01.md').json()
        self.assertEqual(doc['text'], '# A\n读📚书\n')
        self.assertEqual(doc['anchors'], {'a':2})
        self.assertEqual(doc['revision'], 'sha256:' + hashlib.sha256(doc['text'].encode()).hexdigest())

    def test_no_cover(self):
        self.put_file('source/001-cover.md', 'No book cover available')
        self.assertIsNone(self.client.get('/api/book').json()['cover'])

    def test_notes_conflict_and_refresh(self):
        path = 'notes/book.md'
        self.assertEqual(self.write(path,'x','stale').status_code,409)
        doc = self.write(path,'a\r\nb').json()
        self.assertEqual(doc, self.doc(path).json())
        self.assertEqual(doc['text'],'a\nb')
        self.assertEqual(self.write(path,'overwrite').status_code,409)
        self.assertEqual(self.write(path,'ok',doc['revision']).status_code,200)
        revision = self.doc(path).json()['revision']
        self.put_file(path,'agent edit')
        self.assertEqual(self.write(path,'discard',revision).status_code,409)
        self.assertEqual(self.doc(path).json()['text'],'agent edit')
        self.assertEqual(self.write('notes/atoms/想法 ①.md','new').status_code,200)
        self.assertEqual(self.write('guides/unit.md','no').status_code,403)

    def test_concurrent_saves(self):
        path = 'notes/topics/a b.md'
        revision = self.doc(path).json()['revision']
        with ThreadPoolExecutor(max_workers=2) as pool:
            codes = list(pool.map(lambda s: self.write(path,s,revision).status_code, ['a','b']))
        self.assertEqual(sorted(codes), [200,409])

    def test_boundary(self):
        for path in ('../book.json', '/etc/passwd', 'notes/../overview.md', 'notes//x.md',
                     'source/ch01.md/../x.md', 'notes/.secret.md', 'notes/.env/a.md',
                     'notes/aaa\\b.md', 'private.md', 'source/assets/x.md', 'original/x.md'):
            with self.subTest(path=path):
                self.assertEqual(self.doc(path).status_code,403)
                self.assertEqual(self.write(path,'bad').status_code,403)
        self.assertEqual(self.client.get('/api/asset',params={'path':'book.json'}).status_code,403)
        self.assertEqual(self.doc('notes/missing.md').status_code,404)

    def test_symlinks(self):
        outside = self.root.parent / 'outside'
        outside.mkdir()
        secret = outside / 'secret.md'
        secret.write_text('private')
        for path in (self.root/'notes/hidden.md', self.dist/'exposed.txt', self.root/'source/assets/link.jpg'):
            path.symlink_to(secret)
        (self.root/'notes/other').symlink_to(outside)
        self.assertEqual(self.doc('notes/hidden.md').status_code,403)
        self.assertEqual(self.write('notes/hidden.md','x').status_code,403)
        self.assertEqual(self.write('notes/other/new.md','x').status_code,403)
        self.assertEqual(self.client.get('/exposed.txt').status_code,403)
        self.assertEqual(self.client.get('/api/asset',params={'path':'source/assets/link.jpg'}).status_code,403)
        self.assertNotIn('hidden.md',self.client.get('/api/book').text)
        self.assertFalse((outside/'new.md').exists())
        self.assertEqual(secret.read_text(),'private')

    def test_origin(self):
        for headers in ({}, {**HEADERS,'Origin':'https://example.org'}, {**HEADERS,'Host':'example.org'},
                        {**HEADERS,'Sec-Fetch-Site':'cross-site'}, {**HEADERS,'Content-Type':'text/plain'}):
            resp = self.client.put('/api/file', headers=headers, json={'path':'notes/book.md', 'text':'x', 'revision':None})
            self.assertEqual(resp.status_code,403)
        self.assertFalse((self.root/'notes/book.md').exists())

    def test_annotations(self):
        document = self.doc('source/ch01.md').json()
        ann = dict(id=str(uuid4()), bookId='b1', path=document['path'], kind='source',
                   revision=document['revision'], start=[2,2], end=[2,3], exact='📚',
                   prefix='读', suffix='书', comment='note', updatedAt='2026-12-14T15:00:00.000Z', precision='exact')
        def post(**kw):
            return self.client.post('/api/annotations', headers=HEADERS,json={**ann,**kw})
        self.assertEqual(post(bookId='different').status_code,422)
        self.assertEqual(post(id='../test').status_code,422)
        self.assertEqual(post(end=[2,5]).status_code,422)
        self.assertEqual(post(revision='stale').status_code,409)
        self.assertEqual(post().json(),ann)
        self.assertEqual(self.client.get('/api/book').json()['annotations'],[ann])
        self.put_file(document['path'],'changed')
        self.assertEqual(post(comment='more').json()['comment'],'more')
        self.assertEqual(post(exact='forged').status_code,409)
        response = self.client.delete('/api/annotations/'+ann['id'],headers=HEADERS)
        self.assertTrue(response.json()['ok'])
        self.assertEqual(self.client.get('/api/book').json()['annotations'],[])

    def test_reading(self):
        self.put_file('reading.json', '{"finishedAt":"earlier","other":2}')
        position = dict(path='overview.md', scroll=0.25)
        response = self.client.put('/api/reading',headers=HEADERS,json=position)
        self.assertEqual(response.json(),position)
        self.assertEqual(self.client.get('/api/book').json()['reading'],position)
        self.assertEqual(json.loads((self.root/'reading.json').read_text()),{**position, 'finishedAt':'earlier', 'other':2})
        self.put_file('reading.json','{broken')
        self.assertEqual(self.client.put('/api/reading',headers=HEADERS,json=position).status_code,409)
        self.assertEqual((self.root/'reading.json').read_text(),'{broken')

    def sample_map(self):
        return dict(version=1, bookId='b1', title='地图', intro=['主线'], recommended='01', reason='起点',
                    stations=[dict(id='01',title='入口',summary='第一站',guide='guides/unit.md',
                                   sources=[dict(path='source/ch01.md',line=2,label='段落')],
                                   next=[dict(id='02',reason='换一个问题')],note='notes/topics/a b.md',
                                   updates=[dict(id='u1',text='补充',discussion='discussions/q.md',question='未决？')],
                                   notedUpdates=['u1']),
                              dict(id='02',title='待展开',summary='第二站',guide='guides/later.md',
                                   sources=[dict(path='source/ch01.md',line=1,label='开头')],
                                   next=[],note='notes/topics/later.md')])

    def catalog(self):
        result = self.client.get('/api/book')
        self.assertEqual(result.status_code, 200)
        return result.json()

    def finish(self, station='01', value=True):
        return self.client.put('/api/station', headers=HEADERS, json=dict(id=station, finished=value))

    def test_chapter_order_and_archive(self):
        data = self.sample_map()
        for chapters in (['02', '01'], ['01']):
            self.put_file('map.json', json.dumps(dict(data, chapters=chapters)))
            current = self.catalog()['map']
            self.assertEqual(current['chapters'], chapters)
            self.assertEqual(len(current['stations']), 2)
        for invalid in ([], ['01', '01'], ['01', 'missing'], ['02']):
            self.put_file('map.json', json.dumps(dict(data, chapters=invalid)))
            self.assertTrue(self.catalog()['mapError'])

    def test_map_live_readiness(self):
        self.assertIsNone(self.catalog()['map'])
        self.assertNotIn('mapError', self.catalog())
        self.assertEqual(self.finish().status_code, 404)
        data = self.sample_map()
        self.put_file('map.json', json.dumps(data))
        book = self.catalog()
        self.assertNotIn('mapError', book)
        self.assertEqual(book['finished'], [])
        self.assertEqual(book['map']['stations'], [dict(data['stations'][0],ready=True,hasNote=True),
                                                   dict(data['stations'][1],ready=False,hasNote=False)])
        self.put_file('guides/later.md','\n  ')
        self.put_file('notes/topics/later.md','新笔记')
        self.assertEqual(self.catalog()['map']['stations'][1],dict(data['stations'][1],ready=False,hasNote=True))
        self.put_file('guides/later.md','新导读')
        self.assertTrue(self.catalog()['map']['stations'][1]['ready'])

    def test_map_fallback_and_recovery(self):
        self.put_file('map.json', '{unfinished')
        bad = self.catalog()
        self.assertIsNone(bad['map'])
        self.assertTrue(bad['mapError'])
        data = self.sample_map()
        self.put_file('map.json', json.dumps(data))
        original = self.catalog()['map']
        first, second = data['stations']
        for broken in [dict(data,version=True),dict(data,bookId='other'),dict(data,recommended='03'),
                       dict(data,stations=[first,first]),dict(data,stations=[first]),
                       dict(data,stations=[dict(first,notedUpdates=['no-such-update']),second]),
                       dict(data,stations=[dict(first,guide='guides/../private.md'),second]),
                       dict(data,stations=[dict(first,note='guides/unit.md'),second]),
                       dict(data,stations=[dict(first,updates=[dict(first['updates'][0],discussion='discussions/missing.md')]),second])]:
            with self.subTest(broken=broken):
                self.put_file('map.json',json.dumps(broken))
                book = self.catalog()
                self.assertEqual(book['map'], original)
                self.assertTrue(book['mapError'])
        for path, line in [('source/ch01.md', 0), ('source/ch01.md', 3), ('source/ch01.md', True),
                           ('source/missing.md', 1), ('guides/unit.md', 1), ('source/../private.md', 1)]:
            candidate = self.sample_map()
            candidate['stations'][0]['sources'][0].update(path=path,line=line)
            self.put_file('map.json',json.dumps(candidate))
            self.assertTrue(self.catalog()['mapError'])
        self.put_file('map.json','{')
        self.assertEqual(self.catalog()['map'],original)
        self.put_file('map.json',json.dumps(dict(data,title='恢复')))
        self.assertEqual(self.catalog()['map']['title'],'恢复')
        self.assertNotIn('mapError',self.catalog())
        self.put_file('source/ch01.md','short')
        self.assertTrue(self.catalog()['mapError'])

    def test_map_symlinks(self):
        outside = self.root.parent/'other.md'
        outside.write_text('outside')
        (self.root/'source/other.md').symlink_to(outside)
        (self.root/'guides/later.md').symlink_to(outside)
        data = self.sample_map()
        self.put_file('map.json',json.dumps(data))
        self.assertFalse(self.catalog()['map']['stations'][1]['ready'])
        data['stations'][1]['sources'][0]['path']='source/other.md'
        self.put_file('map.json',json.dumps(data))
        self.assertTrue(self.catalog()['mapError'])

    def test_station_reading(self):
        self.put_file('map.json',json.dumps(self.sample_map()))
        self.put_file('reading.json','{"finishedAt":"before","custom":3}')
        self.assertEqual(self.finish('missing').status_code,404)
        self.assertEqual(self.finish(value='false').status_code,422)
        self.assertEqual(self.client.put('/api/station',json=dict(id='01',finished=True)).status_code,403)
        position = dict(path='source/ch01.md',scroll=12,stationId='01')
        def write_location():
            return self.client.put('/api/reading',headers=HEADERS,json=position)
        with ThreadPoolExecutor(max_workers=3) as pool:
            tasks = [pool.submit(write_location), pool.submit(self.finish), pool.submit(self.finish,'02')]
            self.assertEqual([f.result().status_code for f in tasks],[200]*3)
        self.assertEqual(tasks[0].result().json(),position)
        self.assertEqual(self.catalog()['reading'],position)
        self.assertCountEqual(self.catalog()['finished'],['01','02'])
        self.assertCountEqual(self.finish().json()['finished'],['01','02'])
        self.assertEqual(self.finish('02', False).json(),{'finished':['01']})
        position.pop('stationId')
        self.assertEqual(write_location().json(),position)
        self.assertEqual(self.catalog()['reading'],position)
        self.assertEqual(json.loads((self.root/'reading.json').read_text()),
                         {**position,'finishedStations':['01'],'custom':3,'finishedAt':'before'})
        self.put_file('reading.json','{broken')
        self.assertEqual(self.finish().status_code,409)
        self.assertEqual((self.root/'reading.json').read_text(),'{broken')

    def test_station_annotation(self):
        self.put_file('map.json',json.dumps(self.sample_map()))
        ann = dict(id=str(uuid4()), bookId='b1', path='source/ch01.md', kind='source',stationId='01',
                   revision=self.doc('source/ch01.md').json()['revision'], start=[2,2], end=[2,3],
                   exact='📚', prefix='读', suffix='书', comment='note', updatedAt='2026-12-14T15:00:00.000Z', precision='exact')
        self.assertEqual(self.client.post('/api/annotations', headers=HEADERS,json=ann).json(),ann)
        self.assertEqual(self.catalog()['annotations'],[ann])
