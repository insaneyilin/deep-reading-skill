import json
import os
import re
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET

from import_book import create, digest

PCI_DIR = os.environ.get('DEEP_READ_PCI_DIR')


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

    @unittest.skipUnless(PCI_DIR, 'Optional: set DEEP_READ_PCI_DIR to run the original PCI regression')
    def test_pci(self):
        PCI = Path(PCI_DIR).expanduser()
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder) / 'workspace'
            stats = create(PCI/'pci_book.epub', out, PCI/'PCI_Code')
            self.assertEqual(stats, dict(units=150, toc=324, assets=103, codeBlocks=476, tables=32, pythonFiles=29, warnings=0))
            book = json.loads((out/'book.json').read_text())
            self.assertEqual(book['bookId'],digest((PCI/'pci_book.epub').read_bytes()))
            def check_toc(entries):
                for entry in entries:
                    rows = (out/entry['file']).read_text().splitlines()
                    self.assertTrue(1 <= entry['line'] <= len(rows))
                    check_toc(entry['children'])
            check_toc(book['toc'])
            with ZipFile(PCI/'pci_book.epub') as z:
                for unit in book['units']:
                    content = (out/unit['file']).read_text()
                    original = ET.fromstring(z.read(unit['resource']))
                    self.assertEqual(unit['revision'],digest(content.encode()))
                    expected = [''.join(e.itertext()).strip('\n') for e in original.findall('.//{*}pre')]
                    self.assertEqual(re.findall(r'^```\n(.*?)\n```$', content, re.M|re.S), expected, unit['file'])
                    images = [book['assets']['OEBPS/'+e.attrib['src']] for e in original.findall('.//{*}img')]
                    self.assertEqual(re.findall(r'!\[.*?\]\((assets/[^ )]+)',content),images,unit['file'])
                    if (PCI/'workspace/book.json').exists():
                        self.assertEqual(content,(PCI/'workspace'/unit['file']).read_text())
                for key, rel in book['assets'].items():
                    self.assertEqual(z.read(key),(out/'source'/rel).read_bytes())
            for file in book['companion']:
                target = Path(file['file'])
                self.assertEqual((out/target).read_bytes(),(PCI/'PCI_Code'/target.relative_to('companion')).read_bytes())
            self.assertIn('sqrt(sum_of_squares)', (out/'source/022-ch02s03.md').read_text().splitlines()[83])
            self.assertIn('1/(1+sum_of_squares)',(out/'companion/chapter2/recommendations.py').read_text().splitlines()[37])
