/* Real CKEditor + HTML-to-AKN integration. Run with:
 * CHROME_BIN=/path/to/chrome INDIGO_AKN_SOURCE=/path/to/indigo-akn npm run test:table-editor
 * Requires the Sass CLI, as used by the application asset build.
 * Set LAW_WIDGETS_CSS to test a local build of the akoma-ntoso component CSS.
 * Dependencies default to their installed versions.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const webpack = require('webpack');
const {execFileSync} = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'indigo-table-test-'));
const source = process.env.INDIGO_AKN_SOURCE;
const converter = source ? path.join(source, 'src/html.js') : require.resolve('@lawsafrica/indigo-akn/dist/html.js');
fs.writeFileSync(path.join(temp, 'entry.js'), `import {htmlToAkn} from ${JSON.stringify(converter)}; import {EidRewriter} from ${JSON.stringify(path.join(path.dirname(converter), "eids.js"))}; import {fixTables} from ${JSON.stringify(path.join(path.dirname(converter), "xml.js"))}; window.indigoAkn = {htmlToAkn, EidRewriter, fixTables, foreignElementsSelector: '.foreign'};`);

async function run () {
  await new Promise((resolve, reject) => webpack({
    mode: 'development', entry: path.join(temp, 'entry.js'),
    output: {path: temp, filename: 'converter.js'},
    resolve: {fallback: {fs: false, crypto: false}}
  }, (err, stats) => err || stats.hasErrors() ? reject(err || stats.toString()) : resolve()));
  const templates = path.join(root, 'indigo_app/templates/indigo_api/document');
  function english (s) {
    return s.replace(/{% trans (["'])(.*?)\1 %}/g, '$2')
      .replace(/{% static '([^']+)' %}/g, '/static/$1');
  }
  let toolbar = fs.readFileSync(path.join(templates, '_toolbar.html'), 'utf8').split('<div class="table-editor-wrapper')[1].split('<!-- end table editor wrapper -->')[0];
  toolbar = '<div class="table-editor-wrapper' + toolbar;
  toolbar = english(toolbar.replace(/{% include 'indigo_api\/document\/_table_size_options.html' %}/g, fs.readFileSync(path.join(templates, '_table_size_options.html'), 'utf8')));
  const scripts = ['bower_components/jquery/dist/jquery.js', 'bower_components/underscore/underscore.js', 'bower_components/backbone/backbone.js', 'ckeditor/ckeditor.js', 'javascript/indigo/models.js', 'javascript/indigo/table_layout.js', 'javascript/indigo/table_border_guides.js', 'javascript/indigo/fill_in_preserver.js', 'javascript/indigo/views/table_editor.js'];
  const html = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/static/stylesheets/app.css"></head><body class="document-editor-view">${toolbar}<div class="document-primary-pane-content-pane"><la-akoma-ntoso></la-akoma-ntoso></div>${scripts.map(s => `<script src="/static/${s}"></script>`).join('')}<script src="/bootstrap.js"></script><script src="/converter.js"></script></body></html>`;
  const appCss = execFileSync('sass', ['--no-source-map', '--load-path', path.join(root, 'indigo_app/static'),
    '--load-path', path.join(root, 'node_modules'), path.join(root, 'indigo_app/static/stylesheets/app.scss')], {encoding: 'utf8'});
  const widgetCss = fs.readFileSync(process.env.LAW_WIDGETS_CSS ||
    require.resolve('@lawsafrica/law-widgets/dist/collection/components/akoma-ntoso/akoma-ntoso.css'), 'utf8');
  const server = http.createServer((req, res) => {
    if (req.url === '/') { res.end(html); return; }
    if (req.url === '/static/stylesheets/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(widgetCss + '\n' + appCss); return; }
    const name = req.url === '/html_akn.xsl' ? path.join(root, 'indigo_api/static/xsl/html_akn.xsl') : req.url === '/bootstrap.js' ? require.resolve('bootstrap/dist/js/bootstrap.bundle.min.js') : req.url === '/converter.js' ? path.join(temp, 'converter.js') : path.join(root, 'indigo_app', req.url.split('?')[0]);
    const contentType = {'.js': 'application/javascript', '.svg': 'image/svg+xml'}[path.extname(name)] || 'text/css';
    fs.readFile(name, (err, data) => { res.statusCode = err ? 404 : 200; res.setHeader('Content-Type', contentType); res.end(err ? '' : data); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--enable-blink-features=XSLT', '--enable-features=XSLT']});
    const page = await browser.newPage();
    await page.setViewport({width: 1280, height: 900});
    page.on('pageerror', e => console.error(e));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.evaluate(async () => {
      const xsl = await (await fetch('/html_akn.xsl')).text();
      window.fieldRenderer = new XSLTProcessor();
      fieldRenderer.importStylesheet(new DOMParser().parseFromString(xsl, 'text/xml'));
    });
    async function openTableFormatting () {
      if (await page.$eval('.table-format-toggle', el => el.getAttribute('aria-expanded')) !== 'true') await page.click('.table-format-toggle');
    }
    async function chooseCellSize (value) {
      await page.click('.table-cell-size-toggle');
      await page.click(`.table-format-action[value="${value}"]`);
      assert.equal(await page.$eval('.table-cell-size-toggle', el => el.getAttribute('aria-expanded')), 'false');
    }
    async function useBorderCommand (selector) {
      await page.click('.table-cell-border-toggle');
      assert.equal(await page.$eval('.table-cell-border-toggle', el => el.getAttribute('aria-expanded')), 'true');
      await page.click('.table-cell-border' + selector);
      assert.equal(await page.$eval('.table-cell-border-toggle', el => el.getAttribute('aria-expanded')), 'false');
    }
    await page.evaluate(() => {
      window.$t = s => s;
      window.confirm = () => true;
      const xml = '<table xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0" eId="t1" class="custom akn--text-small" fontsize="9"><tr><td class="cell-custom akn--text-right"><p class="paragraph-custom akn--text-normal akn--text-left">First</p><p class="akn--text-xxsmall">Second</p></td><td class="akn--text-small"><p>Other</p></td></tr></table>';
      window.sourceXml = new DOMParser().parseFromString(xml, 'text/xml');
      window.fixture = '<table id="t1" data-eid="t1" class="akn-table custom akn--text-small"><tbody><tr><td class="akn-td cell-custom akn--text-right"><span class="akn-p paragraph-custom akn--text-normal akn--text-left">First</span><span class="akn-p akn--text-xxsmall">Second</span></td><td class="akn-td akn--text-small"><span class="akn-p">Other</span></td></tr></tbody></table>';
      const content = Object.assign({}, Backbone.Events, {
        document: sourceXml, getElementByScopedId: () => sourceXml.documentElement,
        replaceNode: (old, nodes) => { window.saved = nodes ? new XMLSerializer().serializeToString(nodes[0]) : 'DELETED'; return nodes ? nodes[0] : null; }
      });
      const parent = {render: () => {}, htmlRenderer: {renderXmlElement: () => {
        const div = document.createElement('div'); div.innerHTML = fixture; return div;
      }}};
      window.view = new Indigo.TableEditorView({parent, documentContent: content});
      const container = document.querySelector('la-akoma-ntoso'); container.innerHTML = '<div class="akn--table-container">' + fixture + '<div id="table-note">Table footnote</div></div>';
      view.makeTablesEditable(container); view.editTable(container.querySelector('table'));
      // A detached fragment may contain a top-level table without a parentElement.
      const fragment = document.createDocumentFragment();
      const table = document.createElement('table'); table.id = 'fragment-table'; fragment.append(table);
      view.makeTablesEditable(fragment);
      if (!fragment.querySelector('.table-editor-wrapper table')) throw new Error('Detached table was not wrapped');
    });
    await page.waitForFunction(() => window.view.table && window.view.ckeditor.status === 'ready');
    assert.equal(await page.evaluate(() => view.ckeditor.getData().includes('fontsize')), false);
    assert.equal(await page.evaluate(() => view.editable.contains(document.getElementById('table-note'))), false);
    assert.equal(await page.evaluate(() => view.editable.parentElement.contains(document.getElementById('table-note'))), true);
    // Exercise the real rendered wrapper and real CSS: a dropdown must escape
    // the short table, while only the table scrolls horizontally.
    await page.evaluate(() => {
      const wrapper = view.editable.closest('.table-editor-wrapper');
      wrapper.style.width = '450px';
      view.table.style.minWidth = '1100px';
    });
    await openTableFormatting();
    const layout = await page.evaluate(() => {
      const wrapper = view.editable.closest('.table-editor-wrapper');
      const toggle = wrapper.querySelector('.table-format-toggle');
      const menu = toggle.nextElementSibling;
      const last = menu.lastElementChild;
      const rect = last.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      const toggleLeft = toggle.getBoundingClientRect().left;
      const tableLeft = view.table.getBoundingClientRect().left;
      const scroller = view.editable.closest('.akn--table-container');
      const scrollable = scroller.scrollWidth > scroller.clientWidth;
      scroller.scrollLeft = 100;
      return {menuVisible: last.contains(hit), extendsBelowTable: rect.bottom > view.editable.getBoundingClientRect().bottom,
        scrollable, scrolled: scroller.scrollLeft > 0,
        toolbarMovement: toggle.getBoundingClientRect().left - toggleLeft,
        tableMovement: view.table.getBoundingClientRect().left - tableLeft};
    });
    assert.equal(layout.extendsBelowTable, true);
    assert.equal(layout.menuVisible, true, 'dropdown is visible beyond the short table');
    assert.equal(layout.scrollable, true);
    assert.equal(layout.scrolled, true, 'the table area scrolls horizontally');
    assert.equal(layout.toolbarMovement, 0, 'horizontal scrolling leaves the toolbar in place');
    assert.equal(layout.tableMovement, -100);
    await page.click('.table-format-toggle');
    await page.evaluate(() => {
      view.editable.closest('.akn--table-container').scrollLeft = 0;
      view.table.style.removeProperty('min-width');
      view.editable.closest('.table-editor-wrapper').style.removeProperty('width');
    });

    // Saving without changes must preserve authored table/cell/paragraph classes and legacy fontsize.
    let saved = await page.evaluate(() => { view.saveChanges(); return window.saved; });
    assert.match(saved, /class="custom akn--text-small"/);
    assert.match(saved, /fontsize="9"/);
    assert.match(saved, /class="(?=[^"]*cell-custom)(?=[^"]*akn--text-right)[^"]*"/);
    assert.match(saved, /<p class="(?=[^"]*paragraph-custom)(?=[^"]*akn--text-normal)(?=[^"]*akn--text-left)[^"]*">First<\/p>/);
    assert.match(saved, /<p class="akn--text-xxsmall">Second<\/p>/);
    await page.evaluate(() => view.editTable(document.querySelector('la-akoma-ntoso table')));
    await page.waitForFunction(() => window.view.table && window.view.ckeditor.status === 'ready');
    await page.evaluate(() => {
      const cells = Array.from(view.table.querySelectorAll('td'));
      cells.forEach(c => c.classList.add('cke_table-faked-selection'));
      view.updateToolbar();
    });
    assert.equal(await page.$eval('.table-cell-size-label', e => e.textContent.trim()), 'Mixed');
    // Real Bootstrap dropdowns preserve selection and stay open for table controls.
    await openTableFormatting();
    await page.select('[data-format-target="table"][data-format="size"]', 'normal');
    await page.select('[data-format-target="table"][data-format="alignment"]', 'justify');
    await page.click('.table-remove-padding');
    assert.equal(await page.$eval('.table-toggle-border', el => el.type), 'checkbox');
    await page.evaluate(() => {
      view.table.querySelector('td').classList.add('akn--no-border');
      view.updateToolbar();
    });
    // Legacy cell flags represented a whole-table PDF setting; unchecking clears them.
    assert.equal(await page.$eval('.table-toggle-border', el => el.checked), true);
    await page.click('.table-toggle-border');
    assert.equal(await page.evaluate(() => view.table.querySelector('.akn--no-border') === null), true);
    await page.click('.table-toggle-border');
    assert.equal(await page.evaluate(() => view.table.classList.contains('akn--no-border')), true);
    await page.waitForFunction(() => view.editable.previousElementSibling.querySelector('svg:not([hidden]) path')?.getAttribute('d'));
    const borderStyles = await page.evaluate(() => {
      const nodes = [view.table, ...view.table.querySelectorAll('th, td')];
      const read = () => nodes.map(el => { const s = getComputedStyle(el); return [s.borderTopWidth, s.borderTopStyle]; });
      const guides = view.editable.previousElementSibling;
      const guideStyle = getComputedStyle(guides.querySelector('path')).strokeDasharray;
      const editing = read();
      document.body.classList.remove('document-editor-view');
      const published = read();
      const guideDisplayOutsideEditor = getComputedStyle(guides).display;
      document.body.classList.add('document-editor-view');
      return {editing, published, guideStyle, guideDisplayOutsideEditor};
    });
    assert.deepEqual(borderStyles.editing, borderStyles.published);
    assert.ok(borderStyles.editing.every(border => border[0] === '0px'));
    assert.equal(borderStyles.guideStyle, '0px, 3px');
    assert.equal(borderStyles.guideDisplayOutsideEditor, 'none');

    assert.equal(await page.evaluate(() => view.table.querySelector('.akn--no-border') === null), true);
    await page.click('.table-toggle-border');
    assert.equal(await page.evaluate(() => view.table.classList.contains('akn--no-border')), false);
    assert.equal(await page.$eval('.table-format-toggle', el => el.getAttribute('aria-expanded')), 'true');
    if (process.env.TABLE_EDITOR_SCREENSHOT) await page.screenshot({path: process.env.TABLE_EDITOR_SCREENSHOT, fullPage: true});
    await page.click('.table-format-toggle');
    await chooseCellSize('xxsmall');
    await page.click('.table-text-left');
    assert.equal(await page.evaluate(() => view.table.querySelector('td').classList.contains('akn--text-left')), true);
    await page.click('.table-text-default');
    assert.equal(await page.evaluate(() => view.table.querySelector('td').classList.contains('akn--text-left')), false);
    await page.click('.table-text-justify');
    if (process.env.TABLE_EDITOR_SCREENSHOT) {
      await page.click('.table-cell-size-toggle');
      await page.screenshot({path: process.env.TABLE_EDITOR_SCREENSHOT.replace('.png', '-cells.png'), fullPage: true});
      await page.click('.table-cell-size-toggle');
    }
    // A caret selection must survive focus moving to a size selector.
    await page.evaluate(() => {
      view.table.querySelectorAll('td').forEach(c => c.classList.remove('cke_table-faked-selection'));
      const range = view.ckeditor.createRange();
      range.moveToElementEditStart(new CKEDITOR.dom.element(view.table.querySelector('td')));
      view.ckeditor.getSelection().selectRanges([range]);
      view.updateToolbar();
    });
    await chooseCellSize('xsmall');
    assert.equal(await page.evaluate(() => view.table.querySelector('td').classList.contains('akn--text-xsmall')), true);
    await chooseCellSize('xxsmall');
    await page.evaluate(() => view.table.setAttribute('fontsize', '123'));
    saved = await page.evaluate(() => { view.saveChanges(); return window.saved; });
    assert.match(saved, /fontsize="9"/);
    assert.match(saved, /class="(?=[^"]*custom)(?=[^"]*akn--text-normal)(?=[^"]*akn--text-justify)(?=[^"]*akn--no-padding)[^"]*"/);
    assert.match(saved, /class="(?=[^"]*cell-custom)(?=[^"]*akn--text-xxsmall)(?=[^"]*akn--text-justify)[^"]*"/);
    assert.match(saved, /class="(?=[^"]*paragraph-custom)(?=[^"]*akn--text-normal)(?=[^"]*akn--text-left)[^"]*"/);
    // Cancel restores the exact original rendered table and never calls replaceNode.
    await page.evaluate(() => { window.saved = null; window.original = document.querySelector('la-akoma-ntoso table').outerHTML; view.editTable(document.querySelector('la-akoma-ntoso table')); });
    await page.waitForFunction(() => window.view.table && window.view.ckeditor.status === 'ready');
    await openTableFormatting();
    await page.select('[data-format-target="table"][data-format="size"]', 'xsmall');
    await page.evaluate(() => view.discardChanges(true));
    assert.equal(await page.evaluate(() => window.saved), null);
    assert.equal(await page.evaluate(() => document.querySelector('la-akoma-ntoso table').outerHTML === window.original), true);
    // No selected cell means cell controls are disabled, table controls remain available.
    await page.evaluate(() => view.editTable(document.querySelector('la-akoma-ntoso table')));
    await page.waitForFunction(() => window.view.table && window.view.ckeditor.status === 'ready');
    await page.evaluate(() => { view.ckeditor.getSelection().removeAllRanges(); view.updateToolbar(); });
    assert.equal(await page.$$eval('[data-selected-cells]', nodes => nodes.every(n => n.disabled)), true);
    assert.equal(await page.$eval('[data-format-target="table"]', e => e.disabled), false);
    assert.equal(await page.$eval('.table-toggle-border', e => e.disabled), false);
    await openTableFormatting();
    await page.click('.table-toggle-border');
    assert.equal(await page.evaluate(() => view.table.classList.contains('akn--no-border')), true);
    // Use the real selected-cell control on a borderless table.
    await page.evaluate(() => {
      const cell = view.table.querySelector('td');
      view.ckeditor.getSelection().selectElement(new CKEDITOR.dom.element(cell));
      view.updateToolbar();
    });
    await useBorderCommand('[data-side="top"]');
    assert.deepEqual(await page.evaluate(() => {
      const cell = view.table.rows[0].cells[0];
      const style = getComputedStyle(cell);
      const guides = view.editable.previousElementSibling;
      return {
        resolved: cell.classList.contains('akn-render-border-top-solid'),
        top: style.borderTopStyle, bottom: style.borderBottomStyle,
        width: style.borderTopWidth, colour: style.borderTopColor,
        inline: cell.style.borderTop, outline: style.outlineStyle,
        hasGuides: !!guides.querySelector('svg:not([hidden]) path')?.getAttribute('d'),
        guideIsEditable: view.editable.contains(guides)
      };
    }), {resolved: true, top: 'solid', bottom: 'none', width: '1px',
      colour: 'rgb(221, 221, 221)', inline: '', outline: 'none', hasGuides: true, guideIsEditable: false});
    assert.equal(await page.evaluate(() => {
      view.aknElement.style.setProperty('--akn-table-border-colour', 'black');
      const colour = getComputedStyle(view.table.rows[0].cells[0]).borderTopColor;
      view.aknElement.style.removeProperty('--akn-table-border-colour');
      return colour;
    }), 'rgb(0, 0, 0)');
    await page.evaluate(() => view.ckeditor.execCommand('undo'));
    await page.waitForFunction(() => !view.table.querySelector('.akn--border-top'));
    await page.evaluate(() => view.ckeditor.execCommand('redo'));
    await page.waitForFunction(() => !!view.table.querySelector('.akn--border-top'));
    await page.evaluate(() => {
      const cell = view.table.rows[0].cells[0];
      view.ckeditor.getSelection().selectElement(new CKEDITOR.dom.element(cell));
      view.insertRowAbove();
    });
    assert.equal(await page.evaluate(() => view.table.rows[0].cells[0].classList.contains('akn--border-top')), true);
    assert.equal(await page.evaluate(() => view.table.rows[1].cells[0].classList.contains('akn--border-top')), false);
    await page.evaluate(() => view.ckeditor.execCommand('undo'));
    await page.waitForFunction(() => view.table.rows.length === 1);
    assert.equal(await page.evaluate(() => view.table.rows[0].cells[0].classList.contains('akn--border-top')), true, 'undo row insertion preserves the earlier border edit');
    // HTML cannot introduce an override absent from the original XML.
    await page.evaluate(() => {
      sourceXml.documentElement.removeAttribute('fontsize');
      view.table.setAttribute('fontsize', '123');
    });
    assert.equal(await page.evaluate(() => view.ckeditor.filter.check('table[fontsize]')), false);
    saved = await page.evaluate(() => { view.saveChanges(); return window.saved; });
    assert.match(saved, /akn--border-top/);
    assert.doesNotMatch(saved, /akn-render-(cell-borders|border-)|border-top\s*:/);
    assert.doesNotMatch(saved, /fontsize=/);
    assert.match(saved, /class="[^"]*akn--no-border[^"]*"/);
    // Border cases include independently expected visibility and canonical storage.
    const borders = JSON.parse(fs.readFileSync(path.join(root, 'indigo_api/tests/table_border_cases.json'), 'utf8'));
    const borderResults = await page.evaluate(cases => cases.map(test => {
      const plan = new Indigo.TableLayout(test.rows).borderPlan(test.default, test.edits);
      const rows = test.rows.map(row => row.map(cell => ({...cell})));
      rows.flat().forEach((cell, i) => { cell.class = plan.tokens[i].join(' '); });
      return {plan, reparsed: new Indigo.TableLayout(rows).borderPlan(test.default)};
    }), borders);
    borders.forEach((test, i) => {
      assert.deepEqual(borderResults[i].plan, test.expected, test.name);
      assert.deepEqual(borderResults[i].reparsed, test.expected, test.name + ' round trip');
    });
    console.log('PASS: per-side borders, undo, row insert and shared Python/JS border fixtures');
    // One language-neutral corpus is consumed by Python and the actual JS planner.
    const cases = JSON.parse(fs.readFileSync(path.join(root, 'indigo_api/tests/table_layout_cases.json'), 'utf8')).cases;
    const results = await page.evaluate(cases => cases.map(test => {
      const plan = new Indigo.TableLayout(test.rows, test.columns === undefined ? null : test.columns).plan();
      const doc = new DOMParser().parseFromString('<table xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"/>', 'text/xml');
      const table = doc.documentElement;
      if (test.columns) {
        const group = doc.createElementNS(table.namespaceURI, 'colgroup');
        for (const width of test.columns) { const col = doc.createElementNS(table.namespaceURI, 'col'); col.setAttribute('width', width + '%'); group.append(col); }
        table.append(group);
      }
      for (const row of test.rows) {
        const tr = doc.createElementNS(table.namespaceURI, 'tr');
        for (const attrs of row) {
          const td = doc.createElementNS(table.namespaceURI, 'td');
          for (const name of ['colspan', 'rowspan', 'style']) if (attrs[name] !== undefined) td.setAttribute(name, attrs[name]);
          tr.append(td);
        }
        table.append(tr);
      }
      const original = new XMLSerializer().serializeToString(table);
      view.removeRedundantColspans(table);
      const xml = new XMLSerializer().serializeToString(table);
      const savedPlan = Indigo.TableLayout.fromTable(table).plan();
      return {plan, savedPlan, xml, unchanged: xml === original};
    }), cases);
    function closeNumbers (actual, expected, name) {
      assert.equal(actual.length, expected.length, name);
      actual.forEach((n, i) => assert.ok(Math.abs(n - expected[i]) < 1e-7, `${name}: ${n} != ${expected[i]}`));
    }
    cases.forEach((test, i) => {
      const result = results[i];
      if (test.expected === null) { assert.equal(result.plan, null, test.name); assert.equal(result.unchanged, true, test.name); return; }
      assert.ok(result.plan, test.name);
      const spans = test.rows.map(() => []);
      result.plan.cells.forEach(cell => spans[cell.row].push(cell.colspan));
      assert.deepEqual(spans, test.expected.spans, test.name);
      closeNumbers(result.plan.compact_widths, test.expected.widths, test.name);
      assert.ok(result.savedPlan, test.name + ' saved plan');
      closeNumbers(result.savedPlan.widths, test.expected.widths, test.name + ' saved widths');
    });
    if (process.env.TABLE_LAYOUT_RESULTS) fs.writeFileSync(process.env.TABLE_LAYOUT_RESULTS, JSON.stringify(results));
    // Saving an otherwise unchanged real CKEditor table cleans both outer and nested spans.
    await page.evaluate(() => {
      fixture = '<table id="t1" data-eid="t1" class="akn-table custom akn--text-small"><tr><th colspan="3" rowspan="1" class="cell-custom" style="width:35%"><p data-eid="p1" class="paragraph-custom akn--text-left">First</p><p class="akn--text-normal">Second</p></th><td colspan="3" style="width:65%">Value</td></tr><tr><td colspan="3"><table><tr><td colspan="4">Nested A</td><td colspan="4">Nested B</td></tr></table></td><td colspan="3">Other</td></tr></table>';
      const html = new DOMParser().parseFromString(fixture, 'text/html').querySelector('table');
      const xml = indigoAkn.htmlToAkn(html).firstElementChild;
      xml.setAttribute('fontsize', '9');
      sourceXml = new DOMParser().parseFromString(new XMLSerializer().serializeToString(xml), 'text/xml');
      view.documentContent.document = sourceXml;
      window.saved = null;
      view.editTable(document.querySelector('la-akoma-ntoso table'));
    });
    await page.waitForFunction(() => window.view.table && window.view.ckeditor.status === 'ready');
    assert.equal(await page.evaluate(() => view.ckeditor.getData().includes('colspan="3"')), true);
    await page.evaluate(() => view.discardChanges(true));
    assert.equal(await page.evaluate(() => window.saved), null);
    assert.equal(await page.evaluate(() => sourceXml.querySelector('th').getAttribute('colspan')), '3');
    await page.evaluate(() => view.editTable(document.querySelector('la-akoma-ntoso table')));
    await page.waitForFunction(() => window.view.table && window.view.ckeditor.status === 'ready');
    const normalized = await page.evaluate(() => {
      view.saveChanges();
      const table = new DOMParser().parseFromString(window.saved, 'text/xml').documentElement;
      return {spans: table.querySelectorAll('[colspan]').length, tables: table.querySelectorAll('table').length,
        classes: table.getAttribute('class'), fontsize: table.getAttribute('fontsize'), heading: table.querySelector('th').getAttribute('class'),
        rowspan: table.querySelector('th').getAttribute('rowspan'), width: table.querySelector('th').getAttribute('style'),
        paragraphs: Array.from(table.querySelector('th').children).map(el => [(el.getAttribute('class') || '').split(/\s+/).sort().join(' '), el.getAttribute('eId'), el.textContent])};
    });
    assert.equal(normalized.spans, 0);
    assert.equal(normalized.tables, 1);
    assert.match(normalized.classes, /custom/);
    assert.match(normalized.classes, /akn--text-small/);
    assert.equal(normalized.fontsize, '9');
    assert.equal(normalized.heading, 'cell-custom');
    assert.equal(normalized.rowspan, '1');
    assert.match(normalized.width, /35%/);
    assert.deepEqual(normalized.paragraphs, [['akn--text-left paragraph-custom', 'p1', 'First'], ['akn--text-normal', null, 'Second']]);
    // Pure preservation API: no CKEditor objects, plugins or widget HTML involved.
    const independent = await page.evaluate(() => {
      const xml = new DOMParser().parseFromString('<table xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"><tr><td><p>Before <fillIn width="6em" eId="outer" xml:lang="en" class="custom">  A\n <b>B</b><fillIn width="2em"/> Z  </fillIn> after <fillIn/></p></td></tr></table>', 'text/xml');
      const html = document.createElement('table');
      html.innerHTML = '<tr><td>Before <span class="akn-fillIn">A <b>B</b><span class="akn-fillIn"></span> Z</span> after <span class="akn-fillIn"></span></td></tr>';
      const originals = Array.from(xml.getElementsByTagNameNS(xml.documentElement.namespaceURI, 'fillIn')).map(n => n.cloneNode(true));
      const before = new XMLSerializer().serializeToString(xml);
      const preserver = new Indigo.FillInPreserver(xml.documentElement, html);
      const copy = html.cloneNode(true);
      const expected = preserver.prepare(copy, html);
      const result = indigoAkn.htmlToAkn(copy);
      preserver.restore(result, expected);
      const fields = Array.from(result.querySelectorAll('fillIn'));
      let rejectsLoss = false;
      try { preserver.restore(document.createDocumentFragment(), expected); } catch (e) { rejectsLoss = true; }
      let rejectsMismatch = false;
      try { new Indigo.FillInPreserver(xml.documentElement, document.createElement('table')); } catch (e) { rejectsMismatch = true; }
      return {equal: fields.length === originals.length && fields.every((n, i) => n.isEqualNode(originals[i])),
        unchanged: before === new XMLSerializer().serializeToString(xml), rejectsLoss, rejectsMismatch};
    });
    assert.deepEqual(independent, {equal: true, unchanged: true, rejectsLoss: true, rejectsMismatch: true});

    async function openFields () {
      await page.evaluate(() => {
        window.saved = null;
        document.querySelector('#table-note')?.remove();
        document.querySelectorAll('[data-bs-toggle="dropdown"][aria-expanded="true"]').forEach(el => el.click());
        window.alerts = [];
        window.alert = message => alerts.push(message);
        sourceXml = new DOMParser().parseFromString('<table xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0" eId="t1"><tr><td><p>Applicant <fillIn eId="blank" width="6em"/> suffix</p></td><td><p>Address <fillIn eId="outer" width="12em" class="custom" xml:lang="en">  Building\n <b>name</b> <fillIn width="3em" eId="nested"/> end  </fillIn> closing</p></td></tr></table>', 'text/xml');
        view.documentContent.document = sourceXml;
        window.originalSource = new XMLSerializer().serializeToString(sourceXml);
        fixture = '<table id="t1" data-eid="t1"><tr><td><span class="akn-p">Applicant <span class="akn-fillIn" data-eid="blank"></span> suffix</span></td><td><span class="akn-p">Address <span class="akn-fillIn" data-eid="outer">Building <b>name</b><span class="akn-fillIn" data-eid="nested"></span> end</span> closing</span></td></tr></table>';
        view.parent.htmlRenderer.renderXmlElement = (model, element) => fieldRenderer.transformToFragment(element, document);
        view.editTable(document.querySelector('la-akoma-ntoso table'));
      });
      await page.waitForFunction(() => view.table && view.ckeditor.status === 'ready');
      assert.equal(await page.evaluate(() => Object.keys(view.ckeditor.widgets.instances).length), 2, 'nested XML is represented by one outer widget');
      assert.equal(await page.evaluate(() => view.table.querySelectorAll('.cke_widget_wrapper[contenteditable="false"]').length), 2);
      assert.equal(await page.evaluate(() => CKEDITOR.version), '4.13.0');
      assert.equal(await page.evaluate(() => {
        view.documentContent.xpath = (expression, root) => sourceXml.evaluate(expression, root,
          () => sourceXml.documentElement.namespaceURI, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
        return view.canEditTable(view.table);
      }), true, 'fillIn does not trigger the unsupported-content guard');
      assert.equal(await page.evaluate(() => view.table.querySelector('.indigo-fill-in').style.width), '6em');
    }
    function checkFields (result, count = 3) {
      assert.equal(result.count, count);
      assert.equal(result.equal, true, 'original nested field XML survives unchanged');
      assert.equal(result.noMarkers, true);
      assert.equal(result.sourceUnchanged, true);
    }
    async function saveFields () {
      return page.evaluate(() => {
        view.saveChanges();
        const savedXml = new DOMParser().parseFromString(window.saved, 'text/xml');
        const originalFields = Array.from(sourceXml.querySelectorAll('fillIn'));
        const fields = Array.from(savedXml.querySelectorAll('fillIn'));
        return {count: fields.length, equal: fields.every((n, i) => n.isEqualNode(originalFields[i])),
          noMarkers: !/INDIGOFILLIN|data-fill-in-token|indigo-fill-in|cke_widget/.test(window.saved),
          sourceUnchanged: originalSource === new XMLSerializer().serializeToString(sourceXml), text: savedXml.documentElement.textContent, xml: saved, source: originalSource};
      });
    }
    await openFields();
    // getData/setData is CKEditor's serialization and undo/clipboard boundary.
    await page.evaluate(() => new Promise(resolve => view.ckeditor.setData(view.ckeditor.getData(), {callback: resolve})));
    assert.equal(await page.evaluate(() => Object.keys(view.ckeditor.widgets.instances).length), 2);
    if (process.env.FILL_IN_EDITOR_SCREENSHOT) await page.screenshot({path: process.env.FILL_IN_EDITOR_SCREENSHOT, clip: {x: 0, y: 0, width: 1280, height: 180}});
    const fieldRoundTrip = await saveFields();
    checkFields(fieldRoundTrip);
    if (process.env.FILL_IN_EDITOR_EVIDENCE) fs.writeFileSync(process.env.FILL_IN_EDITOR_EVIDENCE, JSON.stringify(fieldRoundTrip, null, 2));

    await openFields();
    await page.evaluate(() => {
      const range = view.ckeditor.createRange();
      range.setStart(new CKEDITOR.dom.node(view.table.querySelector('td .akn-p').firstChild), 0);
      range.collapse(true);
      view.ckeditor.focus();
      view.ckeditor.getSelection().selectRanges([range]);
    });
    await page.keyboard.type('Edited ');
    // Even a changed preview cannot rewrite its authoritative XML subtree.
    await page.evaluate(() => { view.table.querySelector('.indigo-fill-in').textContent = 'PREVIEW ONLY'; });
    const edited = await saveFields();
    checkFields(edited);
    assert.match(edited.text, /^Edited Applicant /);
    assert.doesNotMatch(edited.text, /PREVIEW ONLY/);
    assert.match(edited.text, /suffixAddress/);
    assert.match(edited.text, /end {2}.*closing/);

    // Cancel never invokes XML replacement, even after changing or deleting previews.
    await openFields();
    const cancelled = await page.evaluate(() => {
      const original = view.originalTable;
      view.table.querySelector('.indigo-fill-in').closest('.cke_widget_wrapper').remove();
      view.discardChanges(true);
      return {saved: window.saved, sameTable: document.querySelector('la-akoma-ntoso table') === original,
        unchanged: originalSource === new XMLSerializer().serializeToString(sourceXml)};
    });
    assert.deepEqual(cancelled, {saved: null, sameTable: true, unchanged: true});

    // Intentional widget deletion is respected; undo restores its original subtree.
    await openFields();
    await page.evaluate(() => {
      view.ckeditor.fire('saveSnapshot');
      const widget = Object.values(view.ckeditor.widgets.instances)[0];
      view.ckeditor.widgets.del(widget);
      view.ckeditor.fire('saveSnapshot');
      view.ckeditor.execCommand('undo');
      view.ckeditor.execCommand('redo');
      view.ckeditor.execCommand('undo');
    });
    assert.equal(await page.evaluate(() => view.table.querySelectorAll('[data-fill-in-token]').length), 2);
    checkFields(await saveFields());
    await openFields();
    await page.evaluate(() => view.ckeditor.widgets.del(Object.values(view.ckeditor.widgets.instances).find(w => w.element.$ === view.table.querySelector('.indigo-fill-in'))));
    const deleted = await page.evaluate(() => { view.saveChanges(); return new DOMParser().parseFromString(saved, 'text/xml').querySelectorAll('fillIn').length; });
    assert.equal(deleted, 2, 'deleting the empty field retains the outer and nested fields');

    // Duplication within the session preserves XML; the model rewrites duplicate eIds on adoption.
    await openFields();
    await page.evaluate(() => new Promise(resolve => {
      const html = new DOMParser().parseFromString(view.ckeditor.getData(), 'text/html');
      html.querySelector('td').append(html.querySelector('.indigo-fill-in').cloneNode(true));
      view.ckeditor.setData(html.body.innerHTML, {callback: resolve});
    }));
    assert.equal(await page.evaluate(() => Object.keys(view.ckeditor.widgets.instances).length), 3);
    const duplicated = await page.evaluate(() => {
      view.saveChanges();
      const xml = new DOMParser().parseFromString(saved, 'text/xml');
      // This is the same rewriter used by DocumentContent.rewriteIds on adoption.
      new indigoAkn.EidRewriter().rewriteAllEids(xml.documentElement);
      const ids = Array.from(xml.querySelectorAll('[eId]')).map(el => el.getAttribute('eId'));
      return {count: xml.querySelectorAll('fillIn').length, uniqueIds: ids.length === new Set(ids).size};
    });
    assert.deepEqual(duplicated, {count: 4, uniqueIds: true});

    // Foreign/stale clipboard tokens and serialization loss must leave editing open.
    const preservationFailures = [];
    for (const failure of ['unknown', 'filtered', 'conversion', 'serialized-order', 'converted-order']) {
      await openFields();
      const outcome = await page.evaluate(failure => {
        const originalGetData = view.ckeditor.getData;
        const originalConvert = indigoAkn.htmlToAkn;
        if (failure === 'unknown') view.table.querySelector('[data-fill-in-token]').dataset.fillInToken = 'foreign';
        if (failure === 'filtered') view.ckeditor.getData = function() { return originalGetData.call(this).replace(/ data-fill-in-token="[^"]*"/g, ''); };
        if (failure === 'conversion') indigoAkn.htmlToAkn = function(html) {
          const result = originalConvert(html); result.firstElementChild.textContent = ''; return result;
        };
        if (failure === 'serialized-order') view.ckeditor.getData = function() {
          const doc = new DOMParser().parseFromString(originalGetData.call(this), 'text/html');
          const fields = doc.querySelectorAll('[data-fill-in-token]');
          const first = fields[0].dataset.fillInToken;
          fields[0].dataset.fillInToken = fields[1].dataset.fillInToken;
          fields[1].dataset.fillInToken = first;
          return doc.body.innerHTML;
        };
        if (failure === 'converted-order') indigoAkn.htmlToAkn = function(html) {
          const result = originalConvert(html);
          const tokens = Array.from(view.fillInPreserver.fields.keys());
          const walker = result.ownerDocument.createTreeWalker(result, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) walker.currentNode.nodeValue = walker.currentNode.nodeValue
            .replace(tokens[0], 'TEMP').replace(tokens[1], tokens[0]).replace('TEMP', tokens[1]);
          return result;
        };
        view.saveChanges();
        view.ckeditor.getData = originalGetData;
        indigoAkn.htmlToAkn = originalConvert;
        const result = {editing: view.editing, saved: window.saved, alerts: alerts.length,
          unchanged: originalSource === new XMLSerializer().serializeToString(sourceXml)};
        view.discardChanges(true);
        return result;
      }, failure);
      preservationFailures.push({failure, ...outcome});
      assert.deepEqual(outcome, {editing: true, saved: null, alerts: 1, unchanged: true}, failure);
    }
    // Filtering during startup restores the original UI and never writes XML.
    await page.evaluate(() => {
      window.saved = null;
      alerts = [];
      view.ckeditorConfig.disallowedContent = 'span[data-fill-in-token]';
      view.editTable(document.querySelector('la-akoma-ntoso table'));
    });
    await page.waitForFunction(() => alerts.length === 1 && !view.editing);
    assert.equal(await page.evaluate(() => saved), null);
    assert.equal(await page.evaluate(() => originalSource === new XMLSerializer().serializeToString(sourceXml)), true);
    await page.evaluate(() => delete view.ckeditorConfig.disallowedContent);

    // Entire-table deletion must retain session identity and support Cancel,
    // including after actual keyboard deletion and undo/redo restoration.
    const deletionOutcomes = [];
    for (const mode of ['empty-data', 'keyboard-redo', 'save-deletion']) {
      await openFields();
      if (mode === 'keyboard-redo') {
        await page.evaluate(() => {
          view.ckeditor.focus();
          view.ckeditor.fire('saveSnapshot');
          const range = view.ckeditor.createRange();
          range.selectNodeContents(view.ckeditor.editable());
          view.ckeditor.getSelection().selectRanges([range]);
        });
        await page.keyboard.press('Backspace');
        await page.evaluate(() => {
          view.ckeditor.fire('saveSnapshot');
          view.ckeditor.execCommand('undo');
          view.ckeditor.execCommand('redo');
        });
      } else {
        await page.evaluate(() => new Promise(resolve => view.ckeditor.setData('', {callback: resolve})));
      }
      const outcome = await page.evaluate(mode => {
        const original = view.originalTable;
        const noTable = !view.editable.querySelector('table') && !view.table;
        const editable = view.editable;
        if (mode === 'save-deletion') {
          view.saveChanges();
          // The fixture's render stub does not rebuild the page after deletion.
          editable.append(original);
        } else view.discardChanges(true);
        return {noTable, editing: view.editing, editor: !!view.ckeditor, saved,
          restored: mode === 'save-deletion' || document.querySelector('la-akoma-ntoso table') === original};
      }, mode);
      deletionOutcomes.push({mode, ...outcome});
      assert.deepEqual(outcome, {noTable: true, editing: false, editor: false,
        saved: mode === 'save-deletion' ? 'DELETED' : null, restored: true}, mode);
    }

    // Exercise real model rejection and acceptance, not the capture-only stub.
    await openFields();
    await page.evaluate(() => view.discardChanges(true));
    await page.evaluate(() => {
      sourceXml = new DOMParser().parseFromString('<table xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0" eId="t1"><tr><td><p>Name <fillIn width="6em"/></p></td><td rowspan="2"><p>blocked</p></td></tr><tr><td colspan="2"><p>overlap</p></td></tr></table>', 'text/xml');
      view.documentContent.document = sourceXml;
      originalSource = new XMLSerializer().serializeToString(sourceXml);
      view.editTable(document.querySelector('la-akoma-ntoso table'));
    });
    await page.waitForFunction(() => view.table && view.ckeditor.status === 'ready');
    const modelRejection = await page.evaluate(() => {
      window.modelErrors = [];
      Indigo.errorView = {show: e => modelErrors.push(String(e))};
      window.captureReplaceNode = view.documentContent.replaceNode;
      view.documentContent.replaceNode = function(oldNode, newNodes) {
        return Indigo.DocumentContent.prototype.replaceNode.call({xmlDocument: sourceXml, rewriteIds: () => {}}, oldNode, newNodes);
      };
      window.saveEvents = 0;
      view.on('save', () => saveEvents++);
      view.saveChanges();
      return {editing: view.editing, editor: !!view.ckeditor, unchanged: originalSource === new XMLSerializer().serializeToString(sourceXml),
        errors: modelErrors, saveEvents};
    });
    assert.equal(modelRejection.editing, true);
    assert.equal(modelRejection.editor, true);
    assert.equal(modelRejection.unchanged, true);
    assert.equal(modelRejection.saveEvents, 0);
    assert.match(modelRejection.errors.join(' '), /overlapping spans/);
    // Correct the rejected edit and retry in the same session.
    const modelAcceptance = await page.evaluate(() => {
      view.table.rows[1].cells[0].colSpan = 1;
      view.saveChanges();
      const fields = sourceXml.querySelectorAll('fillIn');
      const result = {editing: view.editing, editor: !!view.ckeditor, saveEvents,
        fields: fields.length, width: fields[0].getAttribute('width')};
      view.documentContent.replaceNode = captureReplaceNode;
      view.off('save');
      return result;
    });
    assert.deepEqual(modelAcceptance, {editing: false, editor: false, saveEvents: 1, fields: 1, width: '6em'});

    await openFields();
    await page.evaluate(() => view.discardChanges(true));
    // A missing preview must fail before changing UI state or the source.
    const mismatched = await page.evaluate(() => {
      const original = document.querySelector('la-akoma-ntoso table');
      view.parent.htmlRenderer.renderXmlElement = () => {
        const fragment = document.createDocumentFragment(); fragment.append(document.createElement('table')); return fragment;
      };
      alerts = [];
      view.editTable(original);
      return {editing: view.editing, original: original === document.querySelector('la-akoma-ntoso table'),
        alerts: alerts.length, unchanged: originalSource === new XMLSerializer().serializeToString(sourceXml)};
    });
    assert.deepEqual(mismatched, {editing: false, original: true, alerts: 1, unchanged: true});
    if (process.env.FILL_IN_EDITOR_EVIDENCE) {
      const result = JSON.parse(fs.readFileSync(process.env.FILL_IN_EDITOR_EVIDENCE, 'utf8'));
      result.regressions = {preservationFailures, deletionOutcomes, modelRejection, modelAcceptance};
      fs.writeFileSync(process.env.FILL_IN_EDITOR_EVIDENCE, JSON.stringify(result, null, 2));
    }
    async function openBorderTable (xml, edit = true) {
      await page.evaluate(({xml, edit}) => {
        sourceXml = new DOMParser().parseFromString(xml, 'text/xml');
        view.documentContent.document = sourceXml;
        view.parent.htmlRenderer.renderXmlElement = (_, element) => fieldRenderer.transformToFragment(element, document);
        const container = document.querySelector('la-akoma-ntoso');
        container.replaceChildren(fieldRenderer.transformToFragment(sourceXml.documentElement, document));
        view.makeTablesEditable(container);
        if (edit) view.editTable(container.querySelector('table'));
      }, {xml, edit});
      if (edit) await page.waitForFunction(() => view.table && view.ckeditor.status === 'ready');
    }

    function tableXml (rows) {
      return '<table xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0" eId="t1" class="akn--no-border">' + rows + '</table>';
    }

    await openBorderTable(tableXml('<tr><td colspan="2"><p>Spanning cell</p></td></tr>' +
      '<tr><td class="akn--no-border-top"><p>Gap</p></td><td class="akn--border-top"><p>Border</p></td></tr>'));
    await page.waitForFunction(() => view.editable.previousElementSibling.querySelector('svg:not([hidden]) path')?.getAttribute('d'));
    assert.deepEqual(await page.evaluate(() => {
      const [merged, gap, border] = view.table.querySelectorAll('td');
      const origin = view.table.getBoundingClientRect();
      const gapRect = gap.getBoundingClientRect();
      const borderRect = border.getBoundingClientRect();
      const boundary = gapRect.top - origin.top;
      const segments = view.editable.previousElementSibling.querySelector('path').getAttribute('d').split(' ');
      return {
        mergedBottom: getComputedStyle(merged).borderBottomStyle,
        gapTop: getComputedStyle(gap).borderTopStyle,
        borderTop: getComputedStyle(border).borderTopStyle,
        hasInlineBorders: [merged, gap, border].some(cell => /\bborder/.test(cell.getAttribute('style') || '')),
        guideAtGap: segments.filter(segment => segment === `M${gapRect.left - origin.left},${boundary}H${gapRect.right - origin.left}`).length,
        guideAtBorder: segments.filter(segment => segment === `M${borderRect.left - origin.left},${boundary}H${borderRect.right - origin.left}`).length
      };
    }), {mergedBottom: 'solid', gapTop: 'hidden', borderTop: 'none', hasInlineBorders: false, guideAtGap: 1, guideAtBorder: 0});
    await page.evaluate(() => view.discardChanges(true));

    const nestedGuideTable = tableXml('<tr><td><p>Outer</p><table eId="nested-guide" class="akn--no-border">' +
      '<tr><td><p>Inner</p></td><td class="akn--border-top"><p>Inner with border</p></td></tr></table></td></tr>');
    function countTableGuides (id) {
      const table = document.getElementById(id);
      const {left, top, width, height} = table.getBoundingClientRect();
      const overlay = table.closest('.table-container').previousElementSibling;
      return Array.from(overlay.querySelectorAll('svg:not([hidden])')).filter(svg => {
        const bounds = svg.getBoundingClientRect();
        return Math.abs(bounds.left - left) < 1 && Math.abs(bounds.top - top) < 1 &&
          Math.abs(bounds.width - width) < 1 && Math.abs(bounds.height - height) < 1 &&
          svg.querySelector('path')?.getAttribute('d');
      }).length;
    }
    await openBorderTable(nestedGuideTable, false);
    assert.equal(await page.evaluate(countTableGuides, 'nested-guide'), 1, 'nested preview has its own guide');
    await page.evaluate(() => view.editTable(document.getElementById('t1')));
    await page.waitForFunction(() => view.table && view.ckeditor.status === 'ready');
    assert.equal(await page.evaluate(countTableGuides, 'nested-guide'), 1, 'outer edit keeps the nested guide');
    assert.equal(await page.evaluate(countTableGuides, 't1'), 1, 'outer and inner guides have separate bounds');
    assert.doesNotMatch(await page.evaluate(() => view.ckeditor.getData()), /indigo-table-border-guides|<svg/);
    await page.evaluate(() => view.discardChanges(true));
    assert.equal(await page.evaluate(countTableGuides, 'nested-guide'), 1, 'cancel restores one nested guide');
    await openBorderTable(nestedGuideTable);
    const nestedGuideSaved = await page.evaluate(() => { view.saveChanges(); return window.saved; });
    assert.match(nestedGuideSaved, /<table[^>]*eId="nested-guide"/);
    assert.match(nestedGuideSaved, /akn--border-top/);
    assert.doesNotMatch(nestedGuideSaved, /indigo-table-border-guides|<svg|akn-render-border/);
    await openBorderTable(nestedGuideSaved, false);
    assert.equal(await page.evaluate(countTableGuides, 'nested-guide'), 1, 'reopening the saved table restores the guide');

    await openBorderTable(tableXml('<tr><td class="akn--border-right"><p>Right cell</p></td>' +
      '<td><p>Left cell</p></td></tr>'));
    await page.evaluate(() => { view.editable.dir = 'rtl'; });
    assert.deepEqual(await page.evaluate(() => {
      const [right, left] = view.table.rows[0].cells;
      const {top, bottom, left: shared, right: outer} = right.getBoundingClientRect();
      const origin = view.table.getBoundingClientRect();
      const segments = view.editable.previousElementSibling.querySelector('path').getAttribute('d').split(' ');
      const guidesAt = x => segments.filter(segment =>
        segment === `M${x - origin.left},${top - origin.top}V${bottom - origin.top}`).length;
      return {
        rtl: right.getBoundingClientRect().left === left.getBoundingClientRect().right,
        solidRight: getComputedStyle(right).borderRightStyle,
        guidesAtSolid: guidesAt(outer),
        guidesAtShared: guidesAt(shared)
      };
    }), {rtl: true, solidRight: 'solid', guidesAtSolid: 0, guidesAtShared: 1});
    await page.evaluate(() => view.discardChanges(true));
    console.log('PASS: nested table guides survive editing and save, and RTL guides leave the solid edge clear');

    // Native structural commands can choose a different boundary from the
    // selection or compact the grid. Verify stored intent, not cloned classes.
    const rowspanTable = tableXml('<tr><td rowspan="2" class="akn--border-top"><p>A</p></td><td><p>B</p></td>' +
      '<td class="akn--border-top"><p>C</p></td></tr><tr><td class="akn--border-left"><p>D</p></td><td><p>E</p></td></tr>');
    const mergeTable = tableXml('<tr><td><p>A</p></td><td><p>B</p></td></tr>' +
      '<tr><td class="akn--border-bottom"><p>C</p></td><td><p>D</p></td></tr>' +
      '<tr><td class="akn--border-bottom"><p>E</p></td><td class="akn--border-bottom"><p>F</p></td></tr>');

    function readBorderState () {
      const layout = Indigo.TableLayout.fromTable(view.table);
      return {
        rows: layout.rows.length, columns: layout.geometry(true).columns,
        edges: layout.borderPlan('none', [], true).overrides
      };
    }

    const edgeList = (...keys) => keys.map(key => [key, true]);
    const spanningBefore = {rows: 2, columns: 3, edges: edgeList('h:0:0', 'h:0:2', 'v:1:1')};
    async function dragSelectCells (endSelector, expected) {
      const first = await page.$('.table-editor-active tr:first-of-type td:first-child');
      const last = await page.$('.table-editor-active ' + endSelector);
      await first.scrollIntoView();
      const start = await first.boundingBox();
      const end = await last.boundingBox();
      await page.mouse.move(start.x + 5, start.y + 5);
      await page.mouse.down();
      await page.mouse.move(end.x + 5, end.y + 5, {steps: 10});
      await page.mouse.up();
      const selected = await page.evaluate(() => view.getSelectedCells().map(cell => cell.textContent.trim()));
      assert.deepEqual(selected.sort(), expected);
    }
    async function selectCellsAndMerge (endSelector, expected) {
      await dragSelectCells(endSelector, expected);
      await page.evaluate(() => view.toggleMergeCells());
    }

    const selectionTable = tableXml('<tr><td><p>A</p></td><td><p>B</p></td></tr>' +
      '<tr><td><p>C</p></td><td><p>D</p></td></tr>');
    await openBorderTable(selectionTable);
    const selectionEdges = edgeList('h:0:0', 'h:0:1', 'h:1:0', 'h:1:1', 'v:0:0', 'v:1:0', 'v:2:0');
    const selectFirstRow = () => dragSelectCells('tr:first-of-type td:nth-child(2)', ['A', 'B']);
    await selectFirstRow();
    await useBorderCommand('[data-side="right"]');
    assert.deepEqual((await page.evaluate(readBorderState)).edges, edgeList('v:2:0'));
    await selectFirstRow();
    await useBorderCommand('[value="on"]:not([data-side])');
    assert.deepEqual((await page.evaluate(readBorderState)).edges, selectionEdges);
    await selectFirstRow();
    await useBorderCommand('[value="off"]');
    const hiddenEdges = selectionEdges.map(([edge]) => [edge, false]);
    assert.deepEqual((await page.evaluate(readBorderState)).edges, hiddenEdges);
    await page.evaluate(() => view.ckeditor.execCommand('undo'));
    assert.deepEqual((await page.evaluate(readBorderState)).edges, selectionEdges);
    await page.evaluate(() => view.ckeditor.execCommand('redo'));
    assert.deepEqual((await page.evaluate(readBorderState)).edges, hiddenEdges);
    await selectFirstRow();
    await useBorderCommand('[value="default"]');
    assert.deepEqual((await page.evaluate(readBorderState)).edges, []);
    await page.evaluate(() => view.discardChanges(true));

    const structuralCases = [
      {
        name: 'column insertion beside a rowspan', source: rowspanTable, before: spanningBefore,
        after: {rows: 2, columns: 4, edges: edgeList('h:0:1', 'h:0:3', 'v:2:1')},
        edit: async () => page.evaluate(() => {
          view.ckeditor.getSelection().selectElement(new CKEDITOR.dom.element(view.table.rows[1].cells[0]));
          view.insertColumnLeft();
        })
      },
      {
        name: 'context menu row insertion', source: rowspanTable, before: spanningBefore,
        after: {rows: 3, columns: 3, edges: edgeList('h:0:0', 'h:0:2', 'v:1:2')},
        edit: async () => page.evaluate(() => {
          view.ckeditor.getSelection().selectElement(new CKEDITOR.dom.element(view.table.rows[0].cells[0]));
          // Execute the command registered by the real CKEditor context menu.
          view.ckeditor.execCommand(view.ckeditor.getMenuItem('tablerow_insertBefore').command);
        })
      },
      {
        name: 'context menu single-cell insertion into a short row',
        source: tableXml('<tr><td class="akn--border-top"><p>A</p></td><td><p>B</p></td></tr>' +
          '<tr><td><p>C</p></td><td><p>D</p></td></tr>'),
        before: {rows: 2, columns: 2, edges: edgeList('h:0:0')},
        after: {rows: 2, columns: 3, edges: edgeList('h:0:1')},
        edit: async () => page.evaluate(() => {
          view.ckeditor.getSelection().selectElement(new CKEDITOR.dom.element(view.table.rows[0].cells[0]));
          view.ckeditor.execCommand(view.ckeditor.getMenuItem('tablecell_insertBefore').command);
        })
      },
      {
        name: 'merging two full rows', source: mergeTable,
        before: {rows: 3, columns: 2, edges: edgeList('h:2:0', 'h:3:0', 'h:3:1')},
        after: {rows: 2, columns: 2, edges: edgeList('h:1:0', 'h:2:0', 'h:2:1')},
        edit: () => selectCellsAndMerge('tr:nth-child(2) td:nth-child(2)', ['A', 'B', 'C', 'D'])
      },
      {
        name: 'merging the only row with conflicting bottom borders',
        source: tableXml('<tr><td class="akn--border-bottom"><p>A</p></td>' +
          '<td class="akn--no-border-bottom"><p>B</p></td></tr>'),
        before: {rows: 1, columns: 2, edges: [['h:1:0', true], ['h:1:1', false]]},
        after: {rows: 1, columns: 2, edges: [['h:1:0', true], ['h:1:1', false]]},
        edit: () => selectCellsAndMerge('tr:first-of-type td:nth-child(2)', ['A', 'B'])
      },
      {
        name: 'merging the only column keeps the gap on the collapsed side',
        source: tableXml('<tr><td class="akn--border-left"><p>A</p></td></tr>' +
          '<tr><td class="akn--no-border-left"><p>B</p></td></tr>'),
        before: {rows: 2, columns: 1, edges: [['v:0:0', true], ['v:0:1', false]]},
        after: {rows: 1, columns: 1, edges: [['v:0:0', false]]},
        edit: () => selectCellsAndMerge('tr:nth-child(2) td:first-child', ['A', 'B'])
      }
    ];
    const captureReplace = await page.evaluateHandle(() => view.documentContent.replaceNode);
    await page.evaluate(() => {
      view.documentContent.replaceNode = function (old, nodes) {
        if (nodes) indigoAkn.fixTables(nodes);
        window.saved = nodes ? new XMLSerializer().serializeToString(nodes[0]) : 'DELETED';
        return nodes ? nodes[0] : null;
      };
    });
    for (const test of structuralCases) {
      await openBorderTable(test.source);
      assert.deepEqual(await page.evaluate(readBorderState), test.before, test.name + ' before');
      assert.equal(await page.evaluate(() => view.table.classList.contains('akn-render-cell-borders')), true,
        test.name + ' paints the authored borders when opening the editor');
      await test.edit();
      assert.deepEqual(await page.evaluate(readBorderState), test.after, test.name + ' after');
      await page.evaluate(() => view.ckeditor.execCommand('undo'));
      assert.deepEqual(await page.evaluate(readBorderState), test.before, test.name + ' undo');
      await page.evaluate(() => view.ckeditor.execCommand('redo'));
      assert.deepEqual(await page.evaluate(readBorderState), test.after, test.name + ' redo');
      const xml = await page.evaluate(() => { view.saveChanges(); return saved; });
      assert.doesNotMatch(xml, /akn-render-(cell-borders|border-)|border-(top|right|bottom|left)\s*:/);
      await openBorderTable(xml);
      assert.deepEqual(await page.evaluate(readBorderState), test.after, test.name + ' save and reopen');
      await page.evaluate(() => view.discardChanges(true));
    }
    await page.evaluate(replaceNode => { view.documentContent.replaceNode = replaceNode; }, captureReplace);
    await captureReplace.dispose();
    console.log('PASS: structural border edits preserve intent through undo, redo, save and reopen');

    console.log('PASS: ordered tokens, empty-table save/cancel and undo/redo, real model rejection and correction/retry');
    console.log('PASS: independent lossless nested XML preservation; CKEditor 4.13 widgets, unchanged/edited save, cancel, delete/undo, duplication and safe failure paths');
    console.log('PASS: unclipped dropdowns and horizontal table scrolling, formatting, unchanged save/cancel, selection controls, ' + cases.length + ' shared layout cases, and real CKEditor save normalization with nested tables and metadata preservation');
  } finally {
    if (browser) await browser.close();
    server.close();
    fs.rmSync(temp, {recursive: true, force: true});
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
