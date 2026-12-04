/* Keep the grid, width and border planners in sync with indigo_api/table_layout.py.
 * Shared fixtures cover both implementations. Static methods connect the
 * planners to the browser preview and table editor.
 *
 * Per-cell borders use classes such as akn--border-top to show a side and
 * akn--no-border-top to hide it. With no override, a side follows the table's
 * border setting. A suffix like -1-2 selects a zero-based, half-open range of
 * grid segments along the side of a spanning cell.
 *
 * Both cells facing an edge share one setting. The shorter side stores the
 * override, with ties broken by grid order. The browser draws whole cell sides
 * with collapsed borders. If it cannot draw a segment without closing an
 * intentional gap, it leaves the segment undrawn and retains the authored setting.
 */
(function(exports) {
  'use strict';
  exports.Indigo = exports.Indigo || {};
  const MAX_COLUMNS = 10000;
  const MAX_GRID_SLOTS = 1000000;
  const EPSILON = 1e-7;
  class TableLayout {
    constructor(rows, columnWidths = null) {
      this.rows = rows;
      this.columnWidths = columnWidths;
    }

    /** Read a table's own cell attributes and column widths for planning. */
    static fromTable(table) {
      return new this(this.rows(table), this.columnWidths(table));
    }

    static parseSpan(value) {
      if (value === null || value === undefined || value === '') return 1;
      if (typeof value !== 'string' || !/^[0-9]+$/.test(value)) return null;
      value = value.replace(/^0+/, '') || '0';
      if (value.length > 5) return null;
      const number = Number(value);
      return number >= 1 && number <= MAX_COLUMNS ? number : null;
    }
    static percentageWidth(style) {
      // The last width declaration is authoritative, as in CSS.
      const declarations = (style || '').split(';').filter(part => part.includes(':') && part.split(':')[0].trim().toLowerCase() === 'width');
      const value = declarations.length ? declarations[declarations.length - 1].split(':').slice(1).join(':') : '';
      const match = /^\s*((?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)\s*%\s*$/i.exec(value);
      const number = match ? Number(match[1]) : null;
      return number !== null && Number.isFinite(number) && number <= 100 ? number : null;
    }
    static rows(table) {
      return TableLayout.elements(table).map(row => row.map(cell => ({
        colspan: cell.getAttribute('colspan'), rowspan: cell.getAttribute('rowspan'),
        style: cell.getAttribute('style') || '', class: cell.getAttribute('class') || ''
      })));
    }
    static columnWidths(table) {
      const groups = Array.from(table.children).filter(el => el.localName === 'colgroup');
      if (!groups.length) return null;
      if (groups.length !== 1) return [];
      const widths = [];
      for (const col of groups[0].children) {
        if (col.localName !== 'col') continue;
        const width = col.attributes.length === 1 && col.hasAttribute('width') ? TableLayout.percentageWidth('width:' + col.getAttribute('width')) : null;
        if (width === null) return [];
        widths.push(width);
      }
      return widths;
    }
    /**
     * Place cells on the grid by their row and column spans for width and border planning.
     * Return null for invalid grids. The live editor allows gaps in temporarily short rows.
     */
    geometry(allowGaps = false) {
      const rows = this.rows;
      const occupied = rows.map(() => []);
      const cells = [];
      const divisions = new Set([0]);
      let columns = 0;
      for (let y = 0; y < rows.length; y++) {
        let start = 0;
        for (let index = 0; index < rows[y].length; index++) {
          let covering;
          while ((covering = occupied[y].find(range => range[0] <= start && start < range[1]))) start = covering[1];
          const colspan = TableLayout.parseSpan(rows[y][index].colspan);
          const rowspan = TableLayout.parseSpan(rows[y][index].rowspan);
          if (colspan === null || rowspan === null || y + rowspan > rows.length) return null;
          const end = start + colspan;
          if (end > MAX_COLUMNS) return null;
          for (let r = y; r < y + rowspan; r++) {
            if (occupied[r].some(range => start < range[1] && range[0] < end)) return null;
            occupied[r].push([start, end]);
          }
          divisions.add(start);
          divisions.add(end);
          cells.push({row: y, index, start, end, rowspan});
          columns = Math.max(columns, end);
          start = end;
        }
      }
      if (!columns || columns * rows.length > MAX_GRID_SLOTS) return null;
      if (!allowGaps && occupied.some(row => row.reduce((n, range) => n + range[1] - range[0], 0) !== columns)) return null;
      return {cells, columns, divisions: Array.from(divisions).sort((a, b) => a - b)};
    }
    legacyWidths(layout) {
      const rows = this.rows;
      let widths = Array(layout.columns).fill(0);
      for (const cell of layout.cells) {
        const width = TableLayout.percentageWidth(rows[cell.row][cell.index].style);
        if (cell.end - cell.start === 1 && !widths[cell.start] && width !== null) widths[cell.start] = Math.floor(width);
      }
      let total = widths.reduce((a, b) => a + b, 0);
      let missing = widths.map((w, i) => w ? -1 : i).filter(i => i !== -1);
      if (total > 100 && missing.length) {
        widths = Array(layout.columns).fill(0);
        missing = widths.map((w, i) => i);
        total = 0;
      }
      const fallback = Math.floor((100 - total) / (missing.length || 1));
      missing.forEach(i => { widths[i] = fallback; });
      total = widths.reduce((a, b) => a + b, 0);
      if (total <= 0 || widths.some(w => w <= 0)) return widths.map(() => 100 / widths.length);
      return widths.map(w => w * 100 / total);
    }
    /**
     * Resolve widths for save-time compaction. Use a valid colgroup when present,
     * or infer column boundaries from cell widths and interpolate unused divisions.
     */
    resolveWidths(layout) {
      const rows = this.rows, columnWidths = this.columnWidths;
      const count = layout.columns;
      if (columnWidths !== null) {
        if (columnWidths.length !== count || columnWidths.some(w => typeof w !== 'number' || !Number.isFinite(w) || w <= 0)) return null;
        if (Math.abs(columnWidths.reduce((a, b) => a + b, 0) - 100) > EPSILON) return null;
        return columnWidths.slice();
      }
      const edges = Array.from({length: count + 1}, () => []);
      for (const cell of layout.cells) {
        const width = TableLayout.percentageWidth(rows[cell.row][cell.index].style);
        if (width === null) continue;
        edges[cell.start].push([cell.end, width]);
        edges[cell.end].push([cell.start, -width]);
      }
      let positions = Array(count + 1).fill(null);
      positions[0] = 0;
      const propagate = queue => {
        for (const a of queue) {
          for (const [b, width] of edges[a]) {
            const value = positions[a] + width;
            if (positions[b] === null) { positions[b] = value; queue.push(b); }
            else if (Math.abs(positions[b] - value) > EPSILON) return false;
          }
        }
        return true;
      };
      if (!propagate([0])) return null;
      if (positions[count] !== null) {
        if (positions[count] <= 0) return null;
        const scale = 100 / positions[count];
        positions = positions.map(p => p === null ? null : p * scale);
      } else {
        positions[count] = 100;
        if (!propagate([count])) return null;
      }
      if (edges.some((edge, i) => edge.length && positions[i] === null)) return null;
      const cumulative = [0];
      this.legacyWidths(layout).forEach(w => cumulative.push(cumulative[cumulative.length - 1] + w));
      const known = positions.map((p, i) => p === null ? -1 : i).filter(i => i !== -1);
      for (let n = 1; n < known.length; n++) {
        const left = known[n - 1], right = known[n];
        for (let i = left + 1; i < right; i++) {
          const fraction = (cumulative[i] - cumulative[left]) / (cumulative[right] - cumulative[left]);
          positions[i] = positions[left] + (positions[right] - positions[left]) * fraction;
        }
      }
      const widths = positions.slice(1).map((p, i) => p - positions[i]);
      return widths.every(w => w > 0) ? widths : null;
    }
    static cleanWidth(value) {
      const nearest = Math.floor(value + 0.5);
      return nearest > 0 && Math.abs(value - nearest) < 1e-10 ? nearest : value;
    }
    static borderSides = ['top', 'right', 'bottom', 'left'];
    static borderToken = /^akn--(no-)?border-(top|right|bottom|left)(?:-([0-9]{1,5})-([0-9]{1,5}))?$/;

    borderGrid(allowGaps = false) {
      const layout = this.geometry(allowGaps);
      if (!layout) return null;
      const sides = [], owners = new Map();
      const range = (from, to, key) => Array.from({length: to - from}, (_, i) => key(from + i));
      for (const cell of layout.cells) {
        const {row, start, end, rowspan} = cell;
        const bottom = row + rowspan;
        const perimeter = [
          range(start, end, x => `h:${row}:${x}`),
          range(row, bottom, y => `v:${end}:${y}`),
          range(start, end, x => `h:${bottom}:${x}`),
          range(row, bottom, y => `v:${start}:${y}`)
        ];
        for (const segments of perimeter) {
          for (const edge of segments) {
            if (!owners.has(edge)) owners.set(edge, []);
            owners.get(edge).push(sides.length);
          }
          sides.push(segments);
        }
      }
      return {layout, sides, owners};
    }

    /**
     * Read border classes as shared edge overrides and apply any supplied edits.
     * The toolbar reads the side states. Preview painting uses the whole-side
     * styles, and an explicit edit also writes the new border tokens.
     */
    borderPlan(defaultBorder = 'grid', edits = [], allowGaps = false) {
      const grid = this.borderGrid(allowGaps);
      if (!grid) return null;
      const {layout, sides, owners} = grid;
      const overrides = new Map();
      layout.cells.forEach((cell, i) => {
        const classes = (this.rows[cell.row][cell.index].class || '').split(/\s+/);
        for (const token of classes) {
          const match = TableLayout.borderToken.exec(token);
          if (!match) continue;
          const [, off, side, start, stop] = match;
          const segments = sides[i * 4 + TableLayout.borderSides.indexOf(side)];
          const a = start === undefined ? 0 : Number(start);
          const b = stop === undefined ? segments.length : Number(stop);
          if (a < b && b <= segments.length) {
            for (const edge of segments.slice(a, b)) {
              // Off wins if two hand-written declarations contradict.
              overrides.set(edge, overrides.get(edge) !== false && !off);
            }
          }
        }
      });
      for (const [indices, side, state] of edits) {
        for (const index of indices) {
          for (const edge of sides[index * 4 + TableLayout.borderSides.indexOf(side)]) {
            if (state === 'default') overrides.delete(edge);
            else overrides.set(edge, state === 'on');
          }
        }
      }
      return this.resolveBorders(grid, overrides, defaultBorder);
    }

    resolveBorders({layout, sides, owners}, overrides, defaultBorder) {
      const owned = sides.map(() => new Map());
      const tokens = layout.cells.map(() => []);
      const byLength = (a, b) => sides[a].length - sides[b].length || a - b;
      for (const [edge, state] of overrides) {
        const side = [...owners.get(edge)].sort(byLength)[0];
        owned[side].set(edge, state);
      }
      sides.forEach((segments, sideId) => {
        let a = 0;
        while (a < segments.length) {
          const state = owned[sideId].get(segments[a]);
          let b = a + 1;
          while (b < segments.length && owned[sideId].get(segments[b]) === state) b++;
          if (state !== undefined) {
            const prefix = state ? 'akn--border-' : 'akn--no-border-';
            const suffix = a === 0 && b === segments.length ? '' : `-${a}-${b}`;
            tokens[Math.floor(sideId / 4)].push(prefix + TableLayout.borderSides[sideId % 4] + suffix);
          }
          a = b;
        }
      });
      const visible = new Set(Array.from(owners).filter(([edge, adjacent]) =>
        overrides.get(edge) ?? (defaultBorder === 'grid' || (defaultBorder === 'outer' && adjacent.length === 1))
      ).map(([edge]) => edge));
      const hidden = new Set();
      sides.forEach((segments, id) => {
        if (segments.every(edge => !visible.has(edge))) hidden.add(id);
      });
      const barred = new Set();
      for (const [edge, adjacent] of owners) {
        if (!visible.has(edge) && !adjacent.some(n => hidden.has(n))) adjacent.forEach(n => barred.add(n));
      }
      const paint = sides.map(() => 'none');
      const covered = new Set(), omitted = [], ordered = [...visible].sort();
      for (const edge of ordered) {
        if (covered.has(edge)) continue;
        const eligible = owners.get(edge).filter(n => !barred.has(n))
          .sort((a, b) => sides[b].length - sides[a].length || a - b);
        if (!eligible.length) {
          omitted.push(edge);
          continue;
        }
        const painter = eligible[0];
        paint[painter] = 'solid';
        for (const segment of sides[painter]) {
          if (visible.has(segment)) covered.add(segment);
          else for (const mask of owners.get(segment)) {
            if (hidden.has(mask)) paint[mask] = 'hidden';
          }
        }
      }
      const states = sides.map(segments => {
        const values = new Set(segments.map(edge => overrides.get(edge)));
        if (values.size !== 1) return 'mixed';
        return values.has(undefined) ? 'default' : values.has(true) ? 'on' : 'off';
      });
      const groups = values => layout.cells.map((_, index) => values.slice(index * 4, index * 4 + 4));
      return {tokens, paint: groups(paint), states: groups(states), visible: ordered, omitted, overrides: [...overrides].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
        active: overrides.size > 0};
    }

    static elements(table) {
      return Array.from(table.children).flatMap(el => {
        if (el.localName === 'tr') return [el];
        if (['thead', 'tbody', 'tfoot'].includes(el.localName)) return Array.from(el.children).filter(row => row.localName === 'tr');
        return [];
      }).map(row => Array.from(row.children).filter(el => ['td', 'th'].includes(el.localName)));
    }

    static hasBorderTokens(cells) {
      return cells.some(cell => Array.from(cell.classList).some(token => TableLayout.borderToken.test(token)));
    }

    static defaultBorder(table, cells) {
      if (table.classList.contains('akn--no-border') || cells.some(cell => cell.classList.contains('akn--no-border'))) return 'none';
      return table.classList.contains('akn--no-inner-borders') ? 'outer' : 'grid';
    }

    /** Remove generated border styles before repainting or converting saved HTML to AKN. */
    static clearBorderPaint(table) {
      const rendered = [table, ...TableLayout.elements(table).flat(), ...Array.from(table.children).flatMap(
        el => ['thead', 'tbody', 'tfoot', 'colgroup'].includes(el.localName) ? [el, ...el.children] : [el]
      )];
      for (const el of rendered) {
        if (!el.hasAttribute('data-render-cell-borders')) continue;
        el.removeAttribute('data-render-cell-borders');
        for (const side of TableLayout.borderSides) el.style.removeProperty('border-' + side);
        if (el === table) el.style.removeProperty('border-collapse');
        if (!el.getAttribute('style')) el.removeAttribute('style');
      }
    }

    /** Paint tables, including nested ones, after the document editor renders a fragment. */
    static paintTableBorders(container) {
      for (const table of container.querySelectorAll('table')) TableLayout.paintBorders(table);
    }

    /**
     * Refresh one table after a formatting change, structure command or undo/redo.
     * Apply the plan as temporary styles and update authored classes for explicit edits.
     */
    static paintBorders(table, edits = []) {
      const cells = TableLayout.elements(table).flat();
      const active = TableLayout.hasBorderTokens(cells);
      if (table.hasAttribute('data-render-cell-borders')) TableLayout.clearBorderPaint(table);
      if (!active && !edits.length) return null;
      // Native cell insertion may leave a short row until save pads the grid.
      // The preview draws existing sides without creating placeholder cells.
      const plan = TableLayout.fromTable(table).borderPlan(TableLayout.defaultBorder(table, cells), edits, true);
      if (!plan) return null;
      if (edits.length) TableLayout.writeBorderTokens(cells, plan.tokens);
      if (!plan.active) return plan;
      const neutralise = el => {
        el.setAttribute('data-render-cell-borders', '');
        for (const side of TableLayout.borderSides) el.style.setProperty('border-' + side, 'none', 'important');
      };
      neutralise(table);
      table.style.setProperty('border-collapse', 'collapse', 'important');
      for (const child of table.children) {
        if (['thead', 'tbody', 'tfoot', 'tr', 'colgroup'].includes(child.localName)) neutralise(child);
        if (['thead', 'tbody', 'tfoot', 'colgroup'].includes(child.localName)) {
          for (const el of child.children) neutralise(el);
        }
      }
      cells.forEach((cell, index) => {
        neutralise(cell);
        TableLayout.borderSides.forEach((side, n) => {
          const style = plan.paint[index][n];
          if (style !== 'none') cell.style.setProperty('border-' + side,
            style === 'hidden' ? 'hidden' : '1px solid var(--akn-cell-border-colour, #ddd)', 'important');
        });
      });
      return plan;
    }

    static writeBorderTokens(cells, tokens) {
      cells.forEach((cell, index) => {
        const old = Array.from(cell.classList).filter(token => TableLayout.borderToken.test(token));
        cell.classList.remove(...old);
        cell.classList.add(...tokens[index]);
      });
    }

    /** Capture the grid and border overrides before a native CKEditor structure command. */
    static borderSnapshot(table) {
      const cells = TableLayout.elements(table).flat();
      if (!TableLayout.hasBorderTokens(cells)) return null;
      const planner = TableLayout.fromTable(table);
      const plan = planner.borderPlan(TableLayout.defaultBorder(table, cells));
      return {rows: Array.from(table.rows), cells, layout: planner.geometry(),
        intent: plan?.overrides || [], visible: new Set(plan?.visible)};
    }

    static columnMapping(before, cells, after) {
      const oldSize = before.layout.columns;
      const delta = after.columns - oldSize;
      if (!delta) return Array.from({length: oldSize}, (_, col) => col);

      // CKEditor performs a contiguous insert or delete for column operations.
      // Each surviving cell boundary constrains where that change could have
      // happened. Count agreement over the possible boundaries in linear time.
      const maxStart = Math.min(oldSize, after.columns);
      const votes = new Int32Array(maxStart + 2);
      const afterByCell = new Map(cells.map((cell, i) => [cell, after.cells[i]]));
      const vote = (first, last) => {
        first = Math.max(0, first);
        last = Math.min(maxStart, last);
        if (first <= last) {
          votes[first]++;
          votes[last + 1]--;
        }
      };
      before.cells.forEach((cell, i) => {
        const previous = before.layout.cells[i], current = afterByCell.get(cell);
        if (!current) return;
        for (const edge of ['start', 'end']) {
          const old = previous[edge], shift = current[edge] - old;
          if (shift === 0) vote(old, maxStart);
          else if (shift === delta) vote(0, old + Math.min(0, delta));
          else if (delta < shift && shift < 0) vote(old + shift, old + shift);
        }
      });
      let start = 0, best = -1, score = 0;
      for (let i = 0; i <= maxStart; i++) {
        score += votes[i];
        if (score > best) {
          start = i;
          best = score;
        }
      }
      return Array.from({length: oldSize}, (_, col) => {
        if (col < start) return col;
        if (delta < 0 && col < start - delta) return null;
        return col + delta;
      });
    }

    /** Restore logical column divisions if a full-height merge collapsed them. */
    static keepMergeColumns(table, before, mergedCell) {
      const after = TableLayout.fromTable(table).geometry();
      if (!before.layout || !after || after.columns >= before.layout.columns) return;

      // CKEditor can remove colspan when the merge spans the full height of
      // the table. The original divisions still describe the merged perimeter.
      const oldSpan = mergedCell.getAttribute('colspan');
      mergedCell.colSpan += before.layout.columns - after.columns;
      const restored = TableLayout.fromTable(table).geometry();
      if (restored?.columns !== before.layout.columns) {
        if (oldSpan === null) mergedCell.removeAttribute('colspan');
        else mergedCell.setAttribute('colspan', oldSpan);
      }
    }

    /**
     * After a toolbar or context-menu structure command, map old edge overrides
     * to the actual new grid using surviving rows and cells. For cell-only edits,
     * keep overrides on surviving cells and clear copied overrides from new cells.
     */
    static remapBorders(table, before, {singleCellEdit = false, mergedCell = null} = {}) {
      const cells = TableLayout.elements(table).flat();
      const planner = TableLayout.fromTable(table);
      const grid = planner.borderGrid();
      if (singleCellEdit || !grid || !before.layout) {
        // A cell-only command moves sides with their cells. A short row has
        // no global column remapping. CKEditor clones classes on insertion.
        const surviving = new Set(before.cells);
        for (const cell of cells) {
          if (!surviving.has(cell)) TableLayout.writeBorderTokens([cell], [[]]);
        }
        return;
      }
      const afterRows = new Map(Array.from(table.rows, (row, index) => [row, index]));
      const rows = before.rows.map(row => afterRows.get(row) ?? null);
      const columns = TableLayout.columnMapping(before, cells, grid.layout);
      // Map interior lines to the next surviving slot. Collapsed slots join
      // their facing lines. The outside lines stay on the table perimeter.
      const boundaryMap = (slots, end) => {
        const lines = [0, ...slots.slice(1), end];
        for (let i = lines.length - 2; i > 0; i--) {
          if (lines[i] === null) lines[i] = lines[i + 1];
        }
        return lines;
      };
      const rowLines = boundaryMap(rows, planner.rows.length);
      const columnLines = boundaryMap(columns, grid.layout.columns);
      const remapped = new Map();
      for (const [edge, state] of before.intent) {
        const [direction, line, slot] = edge.split(':');
        const newLine = (direction === 'h' ? rowLines : columnLines)[Number(line)];
        const newSlot = (direction === 'h' ? columns : rows)[Number(slot)];
        if (newSlot === null) continue;
        const key = `${direction}:${newLine}:${newSlot}`;
        // Boundaries inside a merged cell are no longer edges.
        if (grid.owners.has(key)) remapped.set(key, remapped.get(key) !== false && state);
      }
      const defaultBorder = TableLayout.defaultBorder(table, cells);
      const merged = mergedCell && grid.layout.cells[cells.indexOf(mergedCell)];
      if (merged && rows.includes(null)) {
        // A merge can remove an entire row. Its left/right segment then
        // shares the surviving slot, which cannot draw two different states.
        // Preserve gaps on the collapsed side. Explicit row deletion does
        // not use this fallback.
        const sides = columnLines.map((line, old) => ({line, old}))
          .filter(({line}) => line === merged.start || line === merged.end);
        let survivingRow = null;
        rows.forEach((row, oldRow) => {
          if (row !== null) {
            survivingRow = row;
          } else if (survivingRow !== null && survivingRow >= merged.row &&
                     survivingRow < merged.row + merged.rowspan) {
            for (const {line, old} of sides) {
              const key = `v:${line}:${survivingRow}`;
              const owners = grid.owners.get(key);
              if (!owners) continue;
              const visible = remapped.get(key) ?? (defaultBorder === 'grid' ||
                (defaultBorder === 'outer' && owners.length === 1));
              if (visible && !before.visible.has(`v:${old}:${oldRow}`)) remapped.set(key, false);
            }
          }
        });
      }
      const plan = planner.resolveBorders(grid, remapped, defaultBorder);
      TableLayout.writeBorderTokens(cells, plan.tokens);
    }

    /**
     * Plan span and width compaction when the table editor saves. Combine columns
     * across unused divisions while preserving cell widths and ranged border offsets.
     * Return null if compaction is unsafe.
     */
    plan() {
      const layout = this.geometry();
      if (layout === null) return null;
      const widths = this.resolveWidths(layout);
      if (widths === null) return null;
      if (this.rows.some(row => row.some(cell => (cell.class || '').split(/\s+/)
        .some(token => TableLayout.borderToken.test(token) && /[0-9]$/.test(token))))) {
        layout.divisions = Array.from({length: layout.columns + 1}, (_, i) => i);
      }
      const positions = new Map(layout.divisions.map((n, i) => [n, i]));
      const cumulative = [0];
      widths.forEach(w => cumulative.push(cumulative[cumulative.length - 1] + w));
      const compactWidths = layout.divisions.slice(1).map((end, i) => TableLayout.cleanWidth(cumulative[end] - cumulative[layout.divisions[i]]));
      layout.cells.forEach(cell => {
        cell.colspan = positions.get(cell.end) - positions.get(cell.start);
        cell.width = TableLayout.cleanWidth(cumulative[cell.end] - cumulative[cell.start]);
      });
      return {...layout, widths, compact_widths: compactWidths};
    }
  }
  exports.Indigo.TableLayout = TableLayout;
})(window);
