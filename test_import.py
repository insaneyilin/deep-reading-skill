import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from import_book import create, digest


class ImportTest(unittest.TestCase):
    def test_fallback_and_existing_workspace(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            epub = root / 'sample.epub'
            with ZipFile(epub, 'w') as z:
                z.writestr('META-INF/container.xml', '<container><rootfile full-path="a.opf"/></container>')
                z.writestr('a.opf','<package><manifest><item id="one" href="a.xhtml"/></manifest><spine><itemref idref="one"/></spine></package>')
                z.writestr('a.xhtml','<html><body><h1 id="test">章节</h1><pre>    a\n    <b>b</b>\n```</pre><img src="absent.png"/></body></html>')
            out = root / 'reader'
            stats = create(epub, out)
            self.assertEqual(stats['warnings'], 2)
            self.assertEqual(stats['toc'], 1)
            self.assertIn('````\n    a\n    b\n```\n````', (out/'source/001-a.md').read_text())
            with self.assertRaises(FileExistsError):
                create(epub, out)

    def test_navigation_assets_and_companion(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            epub = root / 'sample.epub'
            with ZipFile(epub, 'w') as z:
                z.writestr('META-INF/container.xml', '<container><rootfile full-path="book/a.opf"/></container>')
                z.writestr('book/a.opf', '''<package><metadata><title>Example</title></metadata>
                    <manifest><item id="nav" href="nav.xhtml" properties="nav"/>
                    <item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest>
                    <spine><itemref idref="a"/><itemref idref="b"/></spine></package>''')
                z.writestr('book/nav.xhtml', '''<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc">
                    <ol><li><a href="a.xhtml">Start</a><ol><li><a href="b.xhtml#end">End</a></li></ol></li></ol></nav>''')
                z.writestr('book/a.xhtml', '<html><body><a href="b.xhtml#end">Next</a><img src="pic.png"/></body></html>')
                z.writestr('book/b.xhtml', '<html><body><p>Intro</p><h2 id="end">End</h2></body></html>')
                z.writestr('book/pic.png', b'fixture')
            code = root / 'code'
            code.mkdir()
            (code / 'sample.py').write_text('def example(): pass\n')
            out = root / 'workspace'
            stats = create(epub, out, code)
            self.assertEqual(stats['warnings'], 0)
            book = json.loads((out / 'book.json').read_text())
            self.assertEqual(book['bookId'], digest(epub.read_bytes()))
            child = book['toc'][0]['children'][0]
            self.assertEqual(child['file'], 'source/002-b.md')
            self.assertIn('End', (out / child['file']).read_text().splitlines()[child['line'] - 1])
            self.assertIn('(002-b.md#end)', (out / 'source/001-a.md').read_text())
            self.assertEqual((out / 'source' / book['assets']['book/pic.png']).read_bytes(), b'fixture')
            self.assertEqual(book['companion'][0]['symbols'], [{'name': 'example', 'line': 1}])

    def test_import_is_reproducible(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            epub = root / 'example.epub'
            with ZipFile(epub, 'w') as z:
                z.writestr('META-INF/container.xml', '<container><rootfile full-path="content.opf"/></container>')
                z.writestr('content.opf', '''<package><manifest>
                    <item id="chapter" href="chapter.xhtml"/></manifest>
                    <spine><itemref idref="chapter"/></spine></package>''')
                z.writestr('chapter.xhtml', '''<html><body><h1>Example</h1>
                    <pre>x = 1
print(x)</pre><table><tr><td>Value</td></tr></table>
                    <img src="chart.png"/></body></html>''')
                z.writestr('chart.png', b'chart')
            code = root / 'code'
            code.mkdir()
            script = code / 'example.py'
            script.write_bytes(b'print(1)\r\n')
            first, second = root / 'first', root / 'second'
            stats = create(epub, first, code)
            self.assertEqual(stats, create(epub, second, code))
            self.assertEqual((stats['codeBlocks'], stats['tables'], stats['assets']), (1, 1, 1))
            book = json.loads((first / 'book.json').read_text())
            self.assertEqual(book, json.loads((second / 'book.json').read_text()))
            unit = book['units'][0]
            content = (first / unit['file']).read_bytes()
            self.assertEqual(content, (second / unit['file']).read_bytes())
            self.assertEqual(unit['revision'], digest(content))
            self.assertIn(b'x = 1\nprint(x)', content)
            self.assertIn(book['assets']['chart.png'].encode(), content)
            self.assertEqual((first / 'original/book.epub').read_bytes(), epub.read_bytes())
            self.assertEqual((first / book['companion'][0]['file']).read_bytes(), script.read_bytes())
