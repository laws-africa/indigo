(function(exports) {
  'use strict';

  const svgNamespace = 'http://www.w3.org/2000/svg';

  /**
   * Draw editor-only dotted guides on the missing edges of a borderless table.
   * A single SVG stroke follows each shared edge. Per-cell outlines would draw
   * two inset lines, and CSS borders could change the layout or compete with
   * the real collapsed borders.
   *
   * TableEditorView.addBorderGuides attaches this element beside the CKEditor
   * editable in the same scrolling wrapper. It does so for an already
   * borderless table in the document view, or when any table enters editing.
   * That lets the guide appear when the user switches borders off. The
   * overlay tracks borderless tables in its editable, including nested tables
   * while CKEditor is editing the parent. Its position keeps it aligned during
   * scrolling and out of the HTML that CKEditor serializes for save and undo.
   */
  class TableBorderGuides extends HTMLElement {
    /** Start watching the sibling editable when the document view mounts it. */
    connectedCallback() {
      this.editable = this.parentElement.querySelector(':scope > .table-container');
      this.replaceChildren();
      this.resizeObserver = new ResizeObserver(() => this.draw());
      this.observed = new Set();
      this.mutationObserver = new MutationObserver(() => this.refresh());
      this.mutationObserver.observe(this.editable, {
        subtree: true, childList: true, attributes: true,
        attributeFilter: ['class', 'style', 'dir', 'colspan', 'rowspan']
      });
      this.refresh();
    }

    disconnectedCallback() {
      this.resizeObserver.disconnect();
      this.mutationObserver.disconnect();
    }

    /**
     * Rebind the measured cells after an edit. CKEditor can replace the table
     * or individual cells, and class changes can enable or hide the guide.
     * The resize observer redraws the guide when the same cells change size.
     */
    refresh() {
      const tables = [];
      const targets = new Set();
      for (const table of this.editable.querySelectorAll('table.akn--no-border')) {
        // In the document view a nested table has its own wrapper and guide.
        // CKEditor renders its contents inside the parent's editable instead.
        if (table.closest('.table-container') !== this.editable) continue;
        const cells = exports.Indigo.TableLayout.elements(table).flat();
        tables.push({table, cells});
        targets.add(table);
        cells.forEach(cell => targets.add(cell));
      }
      for (const element of this.observed) if (!targets.has(element)) this.resizeObserver.unobserve(element);
      for (const element of targets) if (!this.observed.has(element)) this.resizeObserver.observe(element);
      this.observed = targets;
      this.tables = tables;

      // Keep one SVG mounted even when hidden. An empty guide element can
      // break CKEditor 4's selection restoration after whole-table deletion.
      const count = Math.max(1, tables.length);
      while (this.children.length > count) this.lastElementChild.remove();
      while (this.children.length < count) {
        const svg = document.createElementNS(svgNamespace, 'svg');
        svg.append(document.createElementNS(svgNamespace, 'path'));
        this.append(svg);
      }
      this.draw();
    }

    draw() {
      if (!this.tables.length) {
        this.firstElementChild.setAttribute('hidden', '');
        return;
      }
      const origin = this.getBoundingClientRect();
      this.tables.forEach(({table, cells}, i) => this.drawTable(table, cells, this.children[i], origin));
    }

    /**
     * Use TableLayout's shared edges and the browser's laid-out cell positions
     * to draw one path. Skip segments with a visible solid border. A hidden
     * side masks its neighbour's solid border in the collapsed grid, leaving
     * that segment available for a guide.
     */
    drawTable(table, cells, svg, origin) {
      svg.setAttribute('hidden', '');
      const rect = table.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const TableLayout = exports.Indigo.TableLayout;
      const grid = TableLayout.fromTable(table).borderGrid(true);
      if (!grid) return;
      const x = Array(grid.layout.columns + 1);
      const y = Array(table.rows.length + 1);
      const rtl = getComputedStyle(table).direction === 'rtl';
      // The grid numbers columns in document order. In RTL the side at
      // the end of a cell is physically left, and CSS uses physical sides.
      const physicalSides = rtl ? ['top', 'left', 'bottom', 'right'] : TableLayout.borderSides;
      grid.layout.cells.forEach(({start, end, row, rowspan}, index) => {
        const cell = cells[index].getBoundingClientRect();
        x[start] = (rtl ? cell.right : cell.left) - rect.left;
        x[end] = (rtl ? cell.left : cell.right) - rect.left;
        y[row] = cell.top - rect.top;
        y[row + rowspan] = cell.bottom - rect.top;
      });
      // A logical division wholly inside spans has no measured boundary.
      for (const divisions of [x, y]) {
        for (let i = 1; i < divisions.length; i++) divisions[i] ??= divisions[i - 1];
      }

      const path = [];
      for (const [edge, sides] of grid.owners) {
        const styles = sides.map(id => {
          const cell = cells[Math.floor(id / 4)];
          const prefix = `akn-render-border-${physicalSides[id % 4]}`;
          if (cell.classList.contains(`${prefix}-hidden`)) return 'hidden';
          return cell.classList.contains(`${prefix}-solid`) ? 'solid' : 'none';
        });
        if (styles.includes('solid') && !styles.includes('hidden')) continue;

        const [direction, line, slot] = edge.split(':');
        const span = Number(slot);
        if (direction === 'h' && x[span] !== x[span + 1]) {
          path.push(`M${x[span]},${y[line]}H${x[span + 1]}`);
        } else if (direction === 'v' && y[span] !== y[span + 1]) {
          path.push(`M${x[line]},${y[span]}V${y[span + 1]}`);
        }
      }

      svg.style.left = `${rect.left - origin.left}px`;
      svg.style.top = `${rect.top - origin.top}px`;
      svg.setAttribute('width', rect.width);
      svg.setAttribute('height', rect.height);
      svg.firstElementChild.setAttribute('d', path.join(' '));
      svg.removeAttribute('hidden');
    }
  }

  customElements.define('indigo-table-border-guides', TableBorderGuides);
})(window);
