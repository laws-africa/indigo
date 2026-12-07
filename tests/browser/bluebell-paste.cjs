/* CHROME_BIN=/path/to/chrome npm run test:bluebell-paste */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const webpack = require('webpack');

const root = path.resolve(__dirname, '../..');
const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/word-border-tables.html'), 'utf8');
const source = name => path.join(root, 'indigo_app/js', name);
const layout = path.join(root, 'indigo_app/static/javascript/indigo/table_layout.js');
const baseline = require.resolve('@lawsafrica/bluebell-monaco');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'indigo-bluebell-paste-'));

async function run () {
  const entry = path.join(temp, 'entry.js');
  fs.writeFileSync(entry, `
    import ${JSON.stringify(layout)};
    import { BluebellGrammarModel } from ${JSON.stringify(baseline)};
    import { IndigoBluebellGrammarModel } from ${JSON.stringify(source('bluebell_paste.js'))};
    import BluebellParser from ${JSON.stringify(source('bluebell.js'))};
    window.pasteModels = { BluebellGrammarModel, IndigoBluebellGrammarModel, BluebellParser };
  `);
  await new Promise((resolve, reject) => webpack({
    mode: 'development', entry, output: {path: temp, filename: 'bundle.js'},
    resolve: {fallback: {fs: false, crypto: false}},
    module: {rules: [{test: /\.wasm$/, type: 'asset/resource'}, {test: /\.css$/, type: 'asset/source'}]}
  }, (error, stats) => error || stats.hasErrors() ? reject(error || stats.toString()) : resolve()));

  const server = http.createServer((req, res) => {
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><script src="/bundle.js" defer></script><textarea class="inputarea"></textarea>');
    } else {
      res.setHeader('Content-Type', req.url.endsWith('.wasm') ? 'application/wasm' : 'application/javascript');
      fs.readFile(path.join(temp, path.basename(req.url)), (error, data) => {
        res.statusCode = error ? 404 : 200;
        res.end(data);
      });
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN, headless: true,
      args: ['--enable-blink-features=XSLT', '--enable-features=XSLT']});
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.evaluate(async () => {
      const uri = '/akn/za/act/2026/1/eng@2026-12-07';
      const parser = new pasteModels.BluebellParser(null, {}, {showAs: 'Test', eid: 'test', href: ''});
      await parser.setup();

      // Exercise the actual clipboard listener and installed Bluebell grammar
      // and parser. The Monaco stub records native paste replacement and undo stops.
      window.replayPaste = async function (html, {before = false, vscode = false} = {}) {
        const Grammar = before ? pasteModels.BluebellGrammarModel : pasteModels.IndigoBluebellGrammarModel;
        const grammar = new Grammar(uri);
        await grammar.setup();
        const input = document.querySelector('.inputarea');
        const field = input.cloneNode();
        input.replaceWith(field);
        let text = '';
        const operations = [];
        grammar.setupPasting({
          getDomNode: () => document.body,
          trigger: (_, action) => operations.push(action),
          pushUndoStop: () => operations.push('undo stop'),
          getSelection: () => ({startLineNumber: 1, startColumn: 1}),
          getModel: () => ({getLineFirstNonWhitespaceColumn: () => 1}),
          executeEdits: (_, [edit]) => { operations.push('insert'); text = edit.text; }
        });
        const clipboard = new DataTransfer();
        clipboard.setData('text/plain', 'plain clipboard text');
        if (html !== null) clipboard.setData('text/html', html);
        if (vscode) clipboard.setData('vscode-editor-data', '{}');
        field.dispatchEvent(new ClipboardEvent('paste', {clipboardData: clipboard}));
        if (!text) return {text, operations};

        const xml = parser.parseWithWasm(text, uri, 'mainBody', '');
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        if (doc.querySelector('parsererror')) throw Error(doc.documentElement.textContent);
        const TableLayout = Indigo.TableLayout;
        const tables = [...doc.querySelectorAll('table')].map(table => {
          const rows = TableLayout.elements(table);
          const cells = rows.flat();
          const planner = TableLayout.fromTable(table);
          const grid = planner.borderGrid();
          const defaultBorder = TableLayout.defaultBorder(table, cells);
          const plan = planner.borderPlan(defaultBorder);
          return {
            cells: rows.map(row => row.map(cell => cell.textContent.trim())),
            spans: cells.map(cell => [cell.getAttribute('rowspan'), cell.getAttribute('colspan')]),
            total: grid?.owners.size ?? null,
            visible: plan?.visible ?? null,
            omitted: plan?.omitted ?? null,
            defaultBorder,
            overrides: plan?.overrides ?? null
          };
        });
        return {text, xml, tables, operations};
      };
    });
    const replay = (html, options) => page.evaluate((html, options) => window.replayPaste(html, options), html, options);
    const before = await replay(fixture, {before: true});
    const after = await replay(fixture);
    assert.deepEqual(after.operations, ['undo', 'undo stop', 'insert', 'undo stop']);
    assert.deepEqual(before.tables.map(table => table.visible.length), [17, 23, 17]);
    assert.deepEqual(after.tables.map(table => table.visible), [
      ['h:0:0', 'h:0:1', 'h:0:2', 'h:2:0', 'h:2:1', 'h:2:2', 'v:0:0', 'v:0:1', 'v:3:0', 'v:3:1'],
      before.tables[1].visible.filter(edge => edge !== 'v:1:1'),
      []
    ]);
    assert.deepEqual(after.tables.map(table => table.omitted), [[], [], []]);
    assert.deepEqual(after.tables.map(table => table.cells), before.tables.map(table => table.cells));
    assert.deepEqual(after.tables.map(table => table.spans), before.tables.map(table => table.spans));
    assert.deepEqual(after.tables.map(table => table.defaultBorder), ['grid', 'grid', 'none']);
    assert.ok(after.tables[1].spans.some(([, colspan]) => colspan === '2'));
    assert.doesNotMatch(after.xml, /(?:mso-border|border-(?:top|bottom|left|right):)/i);
    assert.doesNotMatch(after.text, /\.Mso/i);
    assert.doesNotMatch(after.xml, /\bMso(?:Normal|Table)/i);

    const mixedClasses = await replay(`<p class="msoNormal external-heading">Before</p>
      <table class="MsoNormalTable external-table akn--no-border"><tr>
      <td class="external-cell akn--border-top" style="border-bottom:none;width:30%">
      <span class="akn-p external-first">First paragraph</span>
      <span class="akn-p external-second">Second paragraph</span></td></tr></table>`);
    assert.doesNotMatch(mixedClasses.text, /(?:\.mso|\.external|\.akn--border-top)/i);
    assert.deepEqual(mixedClasses.xml.match(/class="[^"]*"/g), ['class="akn--no-border-bottom"']);
    assert.match(mixedClasses.xml, /style="width: 30%;"/);
    assert.match(mixedClasses.xml, />Before<\/p>.*>First paragraph<\/p>\s*<p[^>]*>Second paragraph<\/p>/s);

    const external = await replay('<p class="external akn--text-left">Text <span class="akn-remark">Note</span></p>');
    assert.doesNotMatch(external.xml, /class="/);
    assert.match(external.xml, /<remark status="editorial">Note<\/remark>/);

    const rowspan = await replay(`<table class="MsoTableGrid" style="border:none;mso-border-alt:double #333 2pt;
      mso-border-insideh:.75pt solid #333;mso-border-insidev:cell-none">
      <tr><td rowspan="2">A</td><td style="border-left:none;border-bottom:hidden">B</td></tr>
      <tr><td style="mso-border-left-alt:dotted #123 1pt">C</td></tr></table>`);
    assert.deepEqual(rowspan.tables[0].spans[0], ['2', null]);
    assert.deepEqual(rowspan.tables[0].visible, [
      'h:0:0', 'h:0:1', 'h:2:0', 'h:2:1', 'v:0:0', 'v:0:1', 'v:1:1', 'v:2:0', 'v:2:1'
    ]);
    assert.deepEqual(rowspan.tables[0].omitted, []);
    assert.doesNotMatch(rowspan.xml, /mso-border-/i);

    const wordWidths = await replay(`<table class="MsoTableGrid"><tr>
      <td style="mso-border-top-alt:nil">No width</td>
      <td style="mso-border-top-alt:cell-none;width:42% !important">Width only</td>
      </tr></table>`);
    assert.doesNotMatch(wordWidths.xml, /mso-border-/i);
    assert.deepEqual(wordWidths.xml.match(/style="[^"]*"/g), ['style="width: 42% !important;"']);
    assert.deepEqual(wordWidths.tables[0].overrides, [['h:0:0', false], ['h:0:1', false]]);

    const partial = `<table class="MsoTableGrid" style="border:none"><tr>
      <td style="border-right:none;border-bottom:0 solid;mso-border-left-alt:.0pt solid">A</td><td>B</td></tr></table>`;
    assert.deepEqual((await replay(partial)).tables[0].overrides, [['h:1:0', false], ['v:0:0', false]]);
    const rtl = '<table class="MsoTableGrid" dir="rtl"><tr><td style="border-left:none">A</td><td style="border-right:none">B</td></tr></table>';
    assert.deepEqual((await replay(rtl)).tables[0].overrides, [['v:1:0', false]]);
    const inheritedRtl = `<div style="direction:rtl">${rtl.replace(' dir="rtl"', '')}</div>`;
    assert.deepEqual((await replay(inheritedRtl)).tables[0].overrides, [['v:1:0', false]]);
    const ltrOverride = `<div style="direction:rtl">${rtl.replace(' dir="rtl"', ' style="direction:ltr"')}</div>`;
    assert.deepEqual((await replay(ltrOverride)).tables[0].overrides, [['v:0:0', false], ['v:2:0', false]]);
    const nestedRtl = `<table class="MsoTableGrid"><tr><td style="direction:rtl">
      <p>Outer cell</p>${rtl.replace(' dir="rtl"', '')}</td></tr></table>`;
    assert.deepEqual((await replay(nestedRtl)).tables[1].overrides, [['v:1:0', false]]);

    const nestedTable = (caption, outer, inner) => `<p>${caption}</p>
      <table class="MsoTableGrid"><tr><td style="border:${outer}"><p>Outer A</p>
      <table class="MsoTableGrid"><tr><td style="border:${inner}">Inner A</td>
      <td style="border:${inner}">Inner B</td></tr></table><p>Outer tail</p></td>
      <td style="border:${outer}">Outer B</td></tr></table>`;
    const nestedFixture = nestedTable('Gridded parent, borderless child', '1pt solid', 'none') +
      nestedTable('Borderless parent, gridded child', 'none', '1pt solid');
    const nestedAfter = await replay(nestedFixture);
    const fullGrid = ['h:0:0', 'h:0:1', 'h:1:0', 'h:1:1', 'v:0:0', 'v:1:0', 'v:2:0'];
    assert.deepEqual(nestedAfter.tables.map(table => table.visible), [fullGrid, [], [], fullGrid]);
    assert.deepEqual(nestedAfter.tables.map(table => table.omitted), [[], [], [], []]);
    assert.deepEqual(nestedAfter.tables.map(table => table.overrides), [
      [], fullGrid.map(edge => [edge, false]), fullGrid.map(edge => [edge, false]), []
    ]);
    assert.doesNotMatch(nestedAfter.xml, /akn--no-border(?:\s|")/);

    for (const unchanged of [
      '<p>Before</p><table style="border:none"><tr><td style="border:none">Ordinary HTML table</td></tr></table><p>After</p>',
      '<meta name="ProgId" content="Word.Document"><table><tr><td style="border:none" rowspan="3">Invalid grid</td></tr></table>'
    ]) {
      assert.deepEqual(await replay(unchanged), await replay(unchanged, {before: true}));
    }
    assert.deepEqual(await replay(null), {text: '', operations: []});
    assert.deepEqual(await replay(fixture, {vscode: true}), {text: '', operations: []});

    const evidence = process.env.WORD_PASTE_EVIDENCE;
    if (evidence) {
      const clipboard = fs.readFileSync(path.join(evidence, 'word-clipboard.html'), 'utf8');
      const save = (name, result) => {
        fs.writeFileSync(path.join(evidence, `${name}.bluebell.txt`), result.text + '\n');
        fs.writeFileSync(path.join(evidence, `${name}-roundtrip.xml`), result.xml);
        fs.writeFileSync(path.join(evidence, `${name}-edges.json`), JSON.stringify(result.tables, null, 2) + '\n');
      };
      for (const [name, reference] of [['before', before], ['after', after]]) {
        const result = await replay(clipboard, {before: name === 'before'});
        assert.deepEqual(result.tables, reference.tables);
        save(name, result);
      }
      save('nested-before', await replay(nestedFixture, {before: true}));
      save('nested-after', nestedAfter);
    }
    console.log('Bluebell paste round trips passed for Word and ordinary clipboard HTML.');
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => fs.rmSync(temp, {recursive: true, force: true}));
