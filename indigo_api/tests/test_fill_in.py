from pathlib import Path
import re
import subprocess
import tempfile

from django.test import SimpleTestCase
from lxml import etree

from indigo_api.exporters import PDFExporter
from indigo_api.pdf import run_fop


class FillInRenderingTest(SimpleTestCase):
    ns = {'a': 'http://docs.oasis-open.org/legaldocml/ns/akn/3.0',
          'f': 'http://www.w3.org/1999/XSL/Format'}

    def transform(self, content, html=False):
        source = etree.fromstring(f'<p xmlns="{self.ns["a"]}" eId="p1">{content}</p>'.encode())
        return self.transform_xml(source, html)

    def transform_xml(self, source, html=False):
        base = Path(__file__).parents[1] / 'static/xsl'
        if html:
            # The browser loads stylesheet text, without a file/base URL for includes.
            return etree.XSLT(etree.fromstring((base / 'html_akn.xsl').read_bytes()))(source)
        xsl = etree.XML(f'''<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
          <xsl:import href="{(base / 'fo/main-fo.xsl').as_uri()}"/>
          <xsl:template match="/"><root><xsl:apply-templates select="/*"/></root></xsl:template>
        </xsl:stylesheet>''')
        return etree.XSLT(xsl)(source)

    def test_browser_html_stylesheet_has_no_external_dependencies(self):
        path = Path(__file__).parents[1] / 'static/xsl/html_akn.xsl'
        stylesheet = etree.fromstring(path.read_bytes())
        self.assertFalse(stylesheet.xpath('//x:include | //x:import',
                                          namespaces={'x': 'http://www.w3.org/1999/XSL/Transform'}))
        result = etree.XSLT(stylesheet)(etree.parse(str(Path(__file__).parent / 'fixtures/fill_in.xml')))
        self.assertTrue(result.xpath('//span[contains(@class,"akn-fillIn--line")]'))
        self.assertTrue(result.xpath('//span[contains(@class,"akn-fillIn--fixed")]'))
        self.assertTrue(result.xpath('//span[contains(@class,"akn-fillIn--content")]'))

    def test_complete_form_fixture_retains_every_source_word_in_order(self):
        source = etree.parse(str(Path(__file__).parent / 'fixtures/fill_in.xml'))
        fo = self.transform_xml(source)
        # Only the note's generated marker is additional output text.
        source_words = ' '.join(source.getroot().itertext()).split()
        fo_words = [word for word in ' '.join(fo.getroot().itertext()).replace('\u200b', '').split() if word != '1']
        self.assertEqual(source_words, fo_words)
        self.assertFalse(fo.xpath('//*[namespace-uri()="urn:indigo:fill-in"]'))
        self.assertFalse(fo.xpath('//@*[namespace-uri()="urn:indigo:fill-in"]'))

    def test_fixed_fields_are_inline_and_surrounding_text_is_preserved(self):
        for unit in ['em', 'mm', 'cm', 'pt']:
            with self.subTest(unit=unit):
                content = f'Dated this <fillIn width="3{unit}"/> day of <fillIn width="8{unit}"/>, 20<fillIn width="2{unit}"/>.'
                fo = self.transform(content)
                self.assertEqual([f'{n}{unit}' for n in [3, 8, 2]],
                                 fo.xpath('//f:leader/@leader-length', namespaces=self.ns))
                self.assertEqual('Dated this  day of , 20.', ''.join(fo.getroot().itertext()))
                html = self.transform(content, html=True)
                self.assertEqual([f'width:3{unit}', f'width:8{unit}', f'width:2{unit}'],
                                 html.xpath('//span[contains(@class,"akn-fillIn--fixed")]/@style'))
                self.assertEqual([f'3{unit}', f'8{unit}', f'2{unit}'], html.xpath('//span[contains(@class,"akn-fillIn--fixed")]/@data-width'))

    def test_decimal_widths_work_and_blank_metadata_does_not_create_a_sized_box(self):
        for width in ['.5em', '1.25cm', '01.5mm', '2.0pt']:
            for html in [False, True]:
                with self.subTest(width=width, html=html):
                    result = self.transform(f'<fillIn width="{width}">VALUE</fillIn>', html)
                    if html:
                        field = result.getroot()[0]
                        self.assertIn('akn-fillIn--sized', field.get('class'))
                        self.assertEqual('width:' + width, field.get('style'))
                    else:
                        self.assertEqual([width], result.xpath('//f:inline-container/@inline-progression-dimension', namespaces=self.ns))
        result = self.transform('Outer <fillIn width="   ">NAME <fillIn/></fillIn>', True)
        field = result.getroot()[0]
        self.assertEqual('   ', field.get('data-width'))
        self.assertNotIn('akn-fillIn--sized', field.get('class'))
        self.assertNotIn('akn-fillIn-container', field.get('class'))
        self.assertIsNone(field.get('style'))
        self.assertIn('akn-fillIn-container', result.getroot().get('class'))
        fo = self.transform('Outer <fillIn width="   ">NAME <fillIn/></fillIn>')
        self.assertFalse(fo.xpath('//f:inline-container', namespaces=self.ns))

    def test_flexible_field_requests_local_line_alignment(self):
        fo = self.transform('Long <i>styled</i> label <fillIn/>')
        block = fo.xpath('//f:leader', namespaces=self.ns)[0].getparent()
        self.assertEqual('justify', block.get('text-align-last'))
        self.assertIsNone(block.get('start-indent'))
        self.assertEqual('100%', block.find('f:leader', self.ns).get('leader-length.maximum'))
        html = self.transform('Long <i>styled</i> label <fillIn/>', html=True)
        self.assertIn('akn-fillIn-container', html.getroot().get('class'))
        self.assertEqual(1, len(html.xpath('//span[contains(@class,"akn-fillIn--line")]')))
        self.assertEqual(1, len(html.xpath('//i')))

    def test_explicit_breaks_allow_one_flexible_field_per_line(self):
        for html in [False, True]:
            with self.subTest(html=html):
                result = self.transform('Name <fillIn/><br/>Signature <fillIn/><br/>Plain closing text', html)
                self.assertEqual('Name Signature Plain closing text', ' '.join(''.join(result.getroot().itertext()).split()))

    def test_only_field_lines_stretch_and_all_break_segments_remain_in_source_order(self):
        fo = self.transform('<br/>FIRST <i>STYLED</i> <fillIn/><br/><br/>SECOND <fillIn/><br/>PLAIN CLOSING<br/>')
        self.assertEqual(['FIRST', 'STYLED', 'SECOND', 'PLAIN', 'CLOSING'],
                         ' '.join(fo.getroot().itertext()).split())
        lines = fo.getroot()[0].findall('f:block', self.ns)
        self.assertEqual(['relative', 'justify', 'relative', 'justify', 'relative', 'relative'],
                         [x.get('text-align-last') for x in lines])
        self.assertEqual(3, len(fo.xpath('//f:character', namespaces=self.ns)))

    def test_unsupported_widths_are_ignored_for_layout_and_source_is_preserved(self):
        widths = ['100%', '-2em', '0pt', 'NaNcm', '2px', '2.3.4em', '2 em', '1.em', '1.cm', '9' * 400 + 'em']
        for width in widths:
            for content in ['', 'VALUE <i>kept</i>']:
                with self.subTest(width=width, content=content):
                    source = f'Before <fillIn width="{width}">{content}</fillIn>'
                    html = self.transform(source, True)
                    field = html.getroot()[0]
                    self.assertEqual(width, field.get('data-width'))
                    self.assertIsNone(field.get('style'))
                    self.assertNotIn('akn-fillIn--sized', field.get('class'))
                    self.assertEqual('Before ' + ('VALUE kept' if content else ''), ''.join(html.getroot().itertext()))
                    fo = self.transform(source)
                    self.assertFalse(fo.xpath('//f:inline-container', namespaces=self.ns))
                    if content:
                        self.assertFalse(fo.xpath('//f:leader', namespaces=self.ns))
                    else:
                        self.assertIn('akn-fillIn--line', field.get('class'))
                        self.assertEqual(['100%'], fo.xpath('//f:leader/@leader-length.maximum', namespaces=self.ns))

    def test_ambiguous_or_unowned_empty_fields_use_a_fixed_blank(self):
        cases = [('<fillIn/> later text', ['2em']), ('<fillIn/><fillIn/>', ['2em', None]),
                 ('<fillIn/><img src="x"/>', ['2em']), ('<fillIn width="bad"/> later', ['2em'])]
        for content, lengths in cases:
            with self.subTest(content=content):
                fo = self.transform(content)
                self.assertEqual(lengths, [node.get('leader-length') for node in fo.xpath('//f:leader', namespaces=self.ns)])
                html = self.transform(content, True)
                self.assertEqual(['width:2em' if length else None for length in lengths],
                                 [node.get('style') for node in html.xpath('//span[contains(@class,"akn-fillIn ")]')])
                self.assertEqual(bool(None in lengths), 'akn-fillIn-container' in html.getroot().get('class'))
        source = etree.XML(f'<h1 xmlns="{self.ns["a"]}">Heading <fillIn/></h1>')
        for html in [False, True]:
            with self.subTest(html=html):
                result = self.transform_xml(source, html)
                if html:
                    self.assertEqual(['width:2em'], result.xpath('//span[contains(@class,"akn-fillIn ")]/@style'))
                else:
                    self.assertEqual(['2em'], result.xpath('//f:leader/@leader-length', namespaces=self.ns))

    def test_invalid_width_wrappers_do_not_bound_nested_fields(self):
        content = '<fillIn width="bad">FIRST <fillIn/><br/>SECOND <fillIn/></fillIn>'
        fo = self.transform(content)
        self.assertFalse(fo.xpath('//f:inline-container', namespaces=self.ns))
        self.assertEqual(['FIRST', 'SECOND'], ' '.join(fo.getroot().itertext()).split())
        self.assertEqual(['justify', 'justify'], fo.xpath('//f:block/@text-align-last', namespaces=self.ns))
        self.assertFalse(fo.xpath('//*[namespace-uri()="urn:indigo:fill-in"] | //@*[namespace-uri()="urn:indigo:fill-in"]'))
        html = self.transform(content, True)
        self.assertIn('akn-fillIn-container', html.getroot().get('class'))
        self.assertNotIn('akn-fillIn-container', html.getroot()[0].get('class'))
        # The same invalid wrapper must not hide following text from placement.
        result = self.transform('<fillIn width="bad">NAME <fillIn/></fillIn> AFTER')
        self.assertEqual(['2em'], result.xpath('//f:leader/@leader-length', namespaces=self.ns))

    def test_note_and_cell_boundaries_do_not_borrow_an_outer_paragraph(self):
        source = '''Main <authorialNote marker="1" eId="n1"><block name="note">
          N001 <fillIn/><br/>N002 <fillIn/></block></authorialNote> AFTER'''
        fo = self.transform(source)
        self.assertEqual(['2em', '2em'], fo.xpath('//f:leader/@leader-length', namespaces=self.ns))
        self.assertFalse(fo.xpath('//*[namespace-uri()="urn:indigo:fill-in"] | //@*[namespace-uri()="urn:indigo:fill-in"]'))
        self.assertEqual(1, len(fo.xpath('//f:footnote', namespaces=self.ns)))
        for node in fo.xpath('//f:leader', namespaces=self.ns):
            self.assertTrue(node.xpath('ancestor::f:footnote-body', namespaces=self.ns))
        html = self.transform(source, True)
        self.assertEqual(['width:2em', 'width:2em'], html.xpath('//span[contains(@class,"akn-fillIn ")]/@style'))
        self.assertNotIn('akn-fillIn-container', html.getroot().get('class'))
        quote = self.transform('Main <embeddedStructure><block name="quote">Q001 <fillIn/><br/>Q002 <fillIn/></block></embeddedStructure> AFTER')
        self.assertEqual(['2em', '2em'], quote.xpath('//f:leader/@leader-length', namespaces=self.ns))
        self.assertFalse(quote.xpath('//*[namespace-uri()="urn:indigo:fill-in"] | //@*[namespace-uri()="urn:indigo:fill-in"]'))
        cell = etree.XML(f'<table xmlns="{self.ns["a"]}"><tr><td>CELL <fillIn/></td></tr></table>')
        result = self.transform_xml(cell)
        self.assertEqual(['2em'], result.xpath('//f:leader/@leader-length', namespaces=self.ns))

    def test_nonempty_field_content_is_not_discarded(self):
        for html in [False, True]:
            with self.subTest(html=html):
                result = self.transform('Before <fillIn width="8em">AUTHORED <i>VALUE</i></fillIn> After', html)
                self.assertEqual('Before AUTHORED VALUE After', ''.join(result.getroot().itertext()))
                self.assertFalse(result.xpath('//f:leader', namespaces=self.ns))
                if html:
                    self.assertEqual(['width:8em'], result.xpath('//span[contains(@class,"akn-fillIn--content")]/@style'))
                else:
                    self.assertEqual(['8em'], result.xpath('//f:inline-container/@inline-progression-dimension', namespaces=self.ns))

    def test_nested_breaks_keep_formatting_links_notes_and_source_order(self):
        content = '''M001 <b>M002 <ref href="https://example.org">M003 <fillIn/><br/>
          M004 <i>M005</i> <fillIn/></ref> M006</b><br/>M007
          <authorialNote marker="1"><p>M008</p></authorialNote> M009'''
        # M006 follows the second field on the same line: use a fixed blank
        # there, preserving the legitimate terminal placement of the first.
        content = content.replace('M005</i> <fillIn/>', 'M005</i> <fillIn width="3em"/>')
        for html in [False, True]:
            with self.subTest(html=html):
                result = self.transform(content, html)
                # HTML deliberately collects note bodies after the paragraph;
                # preserve that established placement, with each marker once.
                order = [1, 2, 3, 4, 5, 6, 7, 9, 8] if html else list(range(1, 10))
                self.assertEqual([f'M{i:03}' for i in order],
                                 re.findall(r'M\d{3}', ' '.join(result.getroot().itertext())))
                if not html:
                    self.assertEqual(1, len(result.xpath('//f:footnote', namespaces=self.ns)))
                    links = result.xpath('//f:basic-link/@external-destination', namespaces=self.ns)
                    self.assertEqual(['https://example.org'] * 2, links)
                    self.assertEqual(2, len(result.xpath('//f:inline[@font-weight="bold"]', namespaces=self.ns)))
                    self.assertFalse(result.xpath('//*[namespace-uri()="urn:indigo:fill-in"]'))
                    self.assertFalse(result.xpath('//@*[namespace-uri()="urn:indigo:fill-in"]'))

    def test_nested_flexible_fields_use_the_declared_field_boundary(self):
        content = 'BEFORE <fillIn width="12em">NAME <i>label</i> <fillIn/><br/>SECOND <fillIn/></fillIn> AFTER'
        fo = self.transform(content)
        container = fo.xpath('//f:inline-container', namespaces=self.ns)[0]
        self.assertEqual('12em', container.get('inline-progression-dimension'))
        self.assertEqual(2, len(container.xpath('.//f:leader', namespaces=self.ns)))
        self.assertIsNone(fo.getroot()[0].get('text-align-last'))
        html = self.transform(content, html=True)
        self.assertNotIn('akn-fillIn-container', html.getroot().get('class'))
        inner = html.xpath('//span[contains(@class,"akn-fillIn--content")]')[0]
        self.assertIn('akn-fillIn-container', inner.get('class'))
        self.assertEqual('BEFORE NAME label SECOND  AFTER', ''.join(html.getroot().itertext()))

    def test_source_metadata_and_nonempty_fields_do_not_gain_blank_labels(self):
        html = self.transform('<fillIn eId="field1" class="custom" width="6em" title="Applicant" style="color:red"/>', True)
        field = html.getroot()[0]
        self.assertEqual('6em', field.get('data-width'))
        self.assertEqual('color:red;width:6em', field.get('style'))
        self.assertEqual('Applicant', field.get('aria-label'))
        self.assertEqual('field1', field.get('data-eId'))
        self.assertIn('custom', field.get('class'))
        self.assertFalse(html.xpath('//@*[starts-with(name(),"data-fill-in-")]'))
        text = self.transform('<fillIn>Visible <b>content</b></fillIn>', True)
        self.assertFalse(text.xpath('//@role | //@aria-label | //@style'))

    def test_fallback_preserves_source_identifier_for_editor_diagnostics(self):
        html = self.transform('<fillIn eId="field_bad" width="oops"/>', True)
        self.assertEqual('field_bad', html.getroot()[0].get('data-eId'))
        self.assertEqual('oops', html.getroot()[0].get('data-width'))

    def test_line_justification_does_not_leak_into_notes_or_content_fields(self):
        fo = self.transform('''Name <fillIn width="5em">CONTENT</fillIn>
          <authorialNote marker="1"><p>Note body</p></authorialNote> <fillIn/>''')
        self.assertEqual(['relative'], fo.xpath('//f:footnote-body/@text-align-last', namespaces=self.ns))
        self.assertEqual(['relative'], fo.xpath('//f:inline-container/f:block/@text-align-last', namespaces=self.ns))

    def test_lifted_notes_keep_inherited_and_explicit_text_presentation(self):
        for width in [' width="12em"', '']:
            with self.subTest(width=width):
                fo = self.transform(f'''<fillIn{width}><b><i>VALUE
                  <ref href="https://example.org"><authorialNote marker="1">
                    <p class="akn--text-xsmall">NOTE_BODY</p>
                  </authorialNote></ref></i></b></fillIn>''')
                note = fo.xpath('//f:footnote-body//f:block[text()="NOTE_BODY"]', namespaces=self.ns)[0]
                for prop, value in [('font-weight', 'bold'), ('font-style', 'italic'),
                                    ('color', '#D04242'), ('text-decoration', 'underline')]:
                    self.assertEqual([value], note.xpath(f'ancestor-or-self::*[@{prop}][1]/@{prop}'))
                # An explicit note paragraph size wins over inherited scopes.
                self.assertEqual('7pt', note.get('font-size'))
                self.assertEqual(1, len(fo.xpath('//f:footnote-body', namespaces=self.ns)))
                self.assertEqual(1, ' '.join(fo.getroot().itertext()).count('NOTE_BODY'))

    def test_unmarked_paragraph_keeps_ordinary_alignment(self):
        fo = self.transform('Unchanged <i>text</i> and literal ........')
        self.assertFalse(fo.xpath('//@text-align-last'))
        self.assertFalse(fo.xpath('//f:leader', namespaces=self.ns))
        html = self.transform('Unchanged <i>text</i> and literal ........', html=True)
        self.assertNotIn('akn-fillIn-container', html.getroot().get('class'))


class FillInStockFopTestCase(SimpleTestCase):
    def test_nested_breaks_and_content_widths_with_production_transformer(self):
        exporter = PDFExporter()
        entry = Path(exporter.base_xsl_fo_dir) / 'fo_akn.xsl'
        ns = {'f': 'http://www.w3.org/1999/XSL/Format'}
        xml = '''<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"><act><body>
          <p eId="fields"><b>FIRST <fillIn/><br/>SECOND <i>styled</i> <fillIn/></b><br/>PLAIN CLOSING</p>
          <p>Before <fillIn width="8em">VALUE <i>text</i></fillIn> after</p>
          <p>Note <authorialNote marker="1"><p>Note words</p></authorialNote> <fillIn/></p>
          </body></act></akomaNtoso>'''
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            source = folder / 'source.xml'
            source.write_text(xml)
            stylesheet = folder / 'fo.xsl'
            stylesheet.write_text(exporter.update_base_xsl_fo_dir(str(entry)))
            out = folder / 'out.fo.xml'
            run_fop(str(out), tmp, str(source), str(stylesheet), output_fo=True)
            fo = etree.parse(str(out))
            first = fo.xpath('//f:block/f:inline[text()="FIRST "]', namespaces=ns)[0].getparent()
            second = fo.xpath('//f:block/f:inline[text()="SECOND "]', namespaces=ns)[0].getparent()
            closing = fo.xpath('//f:block[text()="PLAIN CLOSING"]', namespaces=ns)[0]
            # A libxslt-only test misses Xalan's broken reverse axes on RTFs.
            # Check each actual output line, not just a successful PDF render.
            self.assertNotEqual(first, second)
            self.assertNotEqual(second, closing)
            self.assertIn('FIRST', ''.join(first.itertext()))
            self.assertNotIn('SECOND', ''.join(first.itertext()))
            self.assertNotIn('PLAIN', ''.join(second.itertext()))
            self.assertEqual('relative', closing.get('text-align-last'))
            self.assertEqual(['8em'], fo.xpath('//f:inline-container/@inline-progression-dimension', namespaces=ns))
            self.assertEqual(['relative'], fo.xpath('//f:footnote-body/@text-align-last', namespaces=ns))
            self.assertFalse(fo.xpath('//*[namespace-uri()="urn:indigo:fill-in"]'))
            self.assertFalse(fo.xpath('//@*[namespace-uri()="urn:indigo:fill-in"]'))
            pdf = folder / 'out.pdf'
            run_fop(str(pdf), tmp, str(source), str(stylesheet))
            self.assertTrue(pdf.read_bytes().startswith(b'%PDF-'))

    def test_nested_content_field_notes_survive_in_actual_pdf(self):
        exporter = PDFExporter()
        entry = Path(exporter.base_xsl_fo_dir) / 'fo_akn.xsl'
        ns = {'f': 'http://www.w3.org/1999/XSL/Format'}
        for width in [' width="12em"', '']:
            with self.subTest(width=width), tempfile.TemporaryDirectory() as tmp:
                folder = Path(tmp)
                xml = f'''<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"><act><body>
                  <p>M001 <fillIn{width}><b><i>M002
                    <authorialNote marker="A"><p>N001 first note.</p></authorialNote></i></b>
                    <fillIn width="6em">M003
                      <authorialNote marker="B"><p>N002 nested note.</p></authorialNote> M004
                    </fillIn> M005
                    <authorialNote marker="C"><p>N003 last note.</p></authorialNote> M006
                  </fillIn> M007 <fillIn/></p>
                  </body></act></akomaNtoso>'''
                source, stylesheet = folder / 'source.xml', folder / 'fo.xsl'
                source.write_text(xml)
                stylesheet.write_text(exporter.update_base_xsl_fo_dir(str(entry)))
                out = folder / 'out.fo.xml'
                run_fop(str(out), tmp, str(source), str(stylesheet), output_fo=True)
                fo = etree.parse(str(out))
                self.assertFalse(fo.xpath('//f:inline-container//f:footnote', namespaces=ns))
                self.assertFalse(fo.xpath('//*[namespace-uri()="urn:indigo:fill-in"] | //@*[namespace-uri()="urn:indigo:fill-in"]'))
                main = ' '.join(fo.xpath('//f:flow//text()[not(ancestor::f:footnote-body)]', namespaces=ns))
                notes = ' '.join(fo.xpath('//f:footnote-body//text()', namespaces=ns))
                self.assertEqual([f'M{i:03}' for i in range(1, 8)], re.findall(r'M\d{3}', main))
                self.assertEqual(['N001', 'N002', 'N003'], re.findall(r'N\d{3}', notes))
                pdf = folder / 'out.pdf'
                run_fop(str(pdf), tmp, str(source), str(stylesheet))
                text = subprocess.check_output(['pdftotext', '-layout', str(pdf), '-'], encoding='utf-8')
                # Wrapped inline boxes have independent lines; coordinate-based
                # PDF extraction can interleave them with surrounding prose.
                # FO above checks source order; PDF must retain every token once.
                self.assertCountEqual([f'M{i:03}' for i in range(1, 8)], re.findall(r'M\d{3}', text))
                self.assertEqual(['N001', 'N002', 'N003'], re.findall(r'N\d{3}', text))
                # Poppler exposes actual PDF emphasis as b/i tags. FO text
                # presence alone cannot detect lost inherited body formatting.
                pdf_xml = etree.fromstring(subprocess.check_output(['pdftohtml', '-xml', '-i', '-stdout', str(pdf)]))
                note = pdf_xml.xpath('//text[contains(.,"N001")]')[0]
                self.assertTrue(note.xpath('.//b'))
                self.assertTrue(note.xpath('.//i'))

    def test_fallbacks_render_in_stock_fop_without_losing_source_order(self):
        exporter = PDFExporter()
        entry = Path(exporter.base_xsl_fo_dir) / 'fo_akn.xsl'
        ns = {'f': 'http://www.w3.org/1999/XSL/Format'}
        xml = '''<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"><act><body>
          <p eId="p1">M001 <fillIn/> M002 <fillIn width="1.em"/> M003
            <fillIn width="bad">M004 <i>kept</i></fillIn> M005 <fillIn width="oops"/></p>
          <h1>M006 <fillIn/></h1>
          <p eId="p2"><fillIn width="bad">M007 <fillIn/><br/>M008 <fillIn/></fillIn></p>
          <p>M009 <authorialNote marker="1"><block name="note">N001 <fillIn/><br/>N002 <fillIn/></block></authorialNote> M010 <fillIn/></p>
          <p>M011 <embeddedStructure><block name="quote">Q001 <fillIn/><br/>Q002 <fillIn/></block></embeddedStructure> M012 <fillIn/></p>
          </body></act></akomaNtoso>'''
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            source, stylesheet = folder / 'source.xml', folder / 'fo.xsl'
            source.write_text(xml)
            stylesheet.write_text(exporter.update_base_xsl_fo_dir(str(entry)))
            out = folder / 'out.fo.xml'
            run_fop(str(out), tmp, str(source), str(stylesheet), output_fo=True)
            fo = etree.parse(str(out))
            leaders = fo.xpath('//f:leader[@leader-pattern="dots"]', namespaces=ns)
            self.assertEqual([('2em', None), ('2em', None), (None, '100%'), ('2em', None), (None, '100%'), (None, '100%'), ('2em', None), ('2em', None), (None, '100%'), ('2em', None), ('2em', None), (None, '100%')],
                             [(node.get('leader-length'), node.get('leader-length.maximum')) for node in leaders])
            self.assertFalse(fo.xpath('//*[namespace-uri()="urn:indigo:fill-in"] | //@*[namespace-uri()="urn:indigo:fill-in"]'))
            expected = [f'M{i:03}' for i in range(1, 13)]
            self.assertEqual(expected, re.findall(r'M\d{3}', ' '.join(fo.getroot().itertext())))
            pdf = folder / 'out.pdf'
            run_fop(str(pdf), tmp, str(source), str(stylesheet))
            text = subprocess.check_output(['pdftotext', str(pdf), '-'], encoding='utf-8')
            self.assertEqual(expected, re.findall(r'M\d{3}', text))
            self.assertEqual(['N001', 'N002'], re.findall(r'N\d{3}', text))
            self.assertEqual(['Q001', 'Q002'], re.findall(r'Q\d{3}', text))
