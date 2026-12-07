import { BluebellGrammarModel } from '@lawsafrica/bluebell-monaco';

const lineStyle = /^(?:solid|double|dashed|dotted|groove|ridge|inset|outset)$/;

function cssBorder (style, side) {
  const type = style.getPropertyValue(`border-${side}-style`);
  if (type === 'hidden') return 'hidden';
  if (type === 'none' || parseFloat(style.getPropertyValue(`border-${side}-width`)) === 0) return 'off';
  if (lineStyle.test(type)) return 'on';
}

function wordBorders (element) {
  const borders = new Map();
  for (const match of (element.getAttribute('style') || '').matchAll(/(?:^|;)\s*mso-border-([\w-]+)\s*:\s*([^;]+)/gi)) {
    const [, side, value] = match;
    const parts = value.toLowerCase().trim().split(/\s+/);
    const width = parts.find(part => /^\d*\.?\d+(?:pt|px)$/.test(part));
    // Word uses both style-first and width-first declarations, including cell-none for inner edges.
    if (parts.includes('hidden')) borders.set(side.toLowerCase(), 'hidden');
    else if (parseFloat(width) === 0 || parts.some(part => /^(?:none|cell-none|nil|0)$/.test(part))) borders.set(side.toLowerCase(), 'off');
    else if (width || parts.some(part => lineStyle.test(part))) borders.set(side.toLowerCase(), 'on');
  }
  return borders;
}

function collapsedEdge (states) {
  if (states.includes('hidden')) return false;
  if (states.includes('on')) return true;
  if (states.every(state => state === 'off')) return false;
}

function isRightToLeft (table) {
  for (let element = table; element; element = element.parentElement) {
    const inline = element.style?.direction;
    if (inline === 'inherit' || inline === 'unset') continue;
    if (inline === 'initial') return false;
    const direction = inline || element.getAttribute('dir')?.toLowerCase();
    if (direction === 'ltr' || direction === 'rtl') return direction === 'rtl';
  }
  return false;
}

function importTableBorders (table, TableLayout) {
  const cells = TableLayout.elements(table).flat();
  const planner = TableLayout.fromTable(table);
  const grid = planner.borderGrid();
  if (!grid) return;

  // The planner counts columns in document order, while CSS names physical sides.
  const sides = isRightToLeft(table) ? ['top', 'left', 'bottom', 'right'] : TableLayout.borderSides;
  const css = cells.flatMap(cell => sides.map(side => cssBorder(cell.style, side)));
  const word = cells.flatMap(cell => {
    const borders = wordBorders(cell);
    return sides.map(side => borders.get(`${side}-alt`) ?? borders.get('alt'));
  });
  const tableBorders = wordBorders(table);
  const visibility = new Map();

  for (const [edge, owners] of grid.owners) {
    // Word often puts border:none on one facing cell and draws the line from
    // the other cell. Its mso alternatives can describe the pre-collapse sides.
    const cssSides = owners.map(owner => css[owner]);
    if (owners.length === 1) {
      const perimeter = cssBorder(table.style, sides[owners[0] % 4]);
      // A table-level border:none is common even when Word draws an outline.
      if (perimeter === 'on' || perimeter === 'hidden') cssSides.push(perimeter);
    }
    let visible = collapsedEdge(cssSides);
    if (visible === undefined) {
      visible = collapsedEdge(owners.map(owner => css[owner] ?? word[owner]));
    }
    if (visible === undefined) {
      const side = sides[owners[0] % 4];
      const fallback = owners.length === 1
        ? tableBorders.get(`${side}-alt`) ?? tableBorders.get('alt')
        : tableBorders.get(edge.startsWith('h:') ? 'insideh' : 'insidev');
      if (fallback !== undefined) visible = fallback === 'on';
    }
    if (visible !== undefined) visibility.set(edge, visible);
  }

  // The legacy borderless flag affects related tables in the HTML and PDF
  // renderers. Use explicit sides in nested tables and their ancestors.
  const borderless = visibility.size === grid.owners.size && [...visibility.values()].every(visible => !visible);
  if (borderless && !table.parentElement.closest('table') && !table.querySelector('table')) {
    table.classList.add('akn--no-border');
  } else {
    // Keep the normal grid as the default where the clipboard gives no decision.
    const overrides = new Map([...visibility].filter(([, visible]) => !visible));
    if (overrides.size) TableLayout.writeBorderTokens(cells, planner.resolveBorders(grid, overrides, 'grid').tokens);
  }
}

function keepCellWidth (cell) {
  // Unsupported Word properties are invisible to CSSOM. Rebuild the style
  // attribute so these declarations cannot survive the HTML converter.
  const width = cell.style.getPropertyValue('width');
  const priority = cell.style.getPropertyPriority('width');
  cell.removeAttribute('style');
  if (width) cell.style.setProperty('width', width, priority);
}

function stripClipboardClasses (body) {
  for (const element of body.querySelectorAll('[class]')) {
    // Keep the structural hints used by HTML-to-AKN. The converter consumes
    // these akn-* markers without storing them as authored classes.
    if (element.localName === 'span' && element.classList.contains('akn-p')) {
      element.className = 'akn-p';
    } else if (element.localName !== 'span' || element.getAttribute('class') !== 'akn-remark') {
      element.removeAttribute('class');
    }
  }
}

/** Import Word borders without storing classes from the HTML clipboard. */
export class IndigoBluebellGrammarModel extends BluebellGrammarModel {
  onPasteHtml (editor, doc) {
    const isWord = doc.head.querySelector('meta[name="ProgId" i][content^="Word.Document" i], meta[name="Generator" i][content^="Microsoft Word" i]') ||
      doc.documentElement.getAttribute('xmlns:w') === 'urn:schemas-microsoft-com:office:word';
    const TableLayout = window.Indigo.TableLayout;
    const tables = [...doc.body.querySelectorAll('table')].filter(table =>
      isWord || [...table.classList].some(name => /^Mso(?:NormalTable|Table)/i.test(name)));
    // Identify Word tables before clearing the classes. Only the imported
    // border classes added below are carried into the document.
    stripClipboardClasses(doc.body);
    for (const table of tables) importTableBorders(table, TableLayout);
    // A containing cell can provide the direction for a nested table. Read
    // the borders and direction of every table before stripping cell styles.
    for (const table of tables) {
      TableLayout.elements(table).flat().forEach(keepCellWidth);
    }
    super.onPasteHtml(editor, doc);
  }
}
