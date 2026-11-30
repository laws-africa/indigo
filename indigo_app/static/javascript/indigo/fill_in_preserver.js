(function(exports) {
  'use strict';
  exports.Indigo = exports.Indigo || {};

  /** Lossless, editor-independent preservation of opaque fillIn subtrees.
   * Only outermost fields become placeholders: their nested XML stays intact.
   * Tokens are private to this editing session; foreign tokens fail closed.
   */
  exports.Indigo.FillInPreserver = class FillInPreserver {
    constructor(xmlTable, htmlTable) {
      this.fields = new Map();
      this.prefix = 'INDIGOFILLIN' + crypto.getRandomValues(new Uint32Array(4)).join('') + 'X';
      const ns = xmlTable.namespaceURI;
      const source = Array.from(xmlTable.getElementsByTagNameNS(ns, 'fillIn'))
        .filter(el => !this.hasFieldAncestor(el, xmlTable, node => node.namespaceURI === ns && node.localName === 'fillIn'));
      const rendered = Array.from(htmlTable.querySelectorAll('.akn-fillIn'))
        .filter(el => !el.parentElement.closest('.akn-fillIn'));
      if (source.length !== rendered.length) throw new Error('Cannot match form fields to source XML.');
      source.forEach((field, i) => {
        const renderedId = rendered[i].getAttribute('data-eid');
        if (renderedId && field.getAttribute('eId') && renderedId !== field.getAttribute('eId')) {
          throw new Error('Form field source order does not match its preview.');
        }
        const token = this.prefix + i + 'END';
        this.fields.set(token, field.cloneNode(true));
        const placeholder = htmlTable.ownerDocument.createElement('span');
        placeholder.className = 'indigo-fill-in';
        placeholder.dataset.fillInToken = token;
        // Reuse the renderer's validated width for display only.
        placeholder.style.width = rendered[i].style.width;
        placeholder.textContent = this.preview(field);
        placeholder.title = 'Form field: edit its contents in text mode';
        rendered[i].replaceWith(placeholder);
      });
    }

    hasFieldAncestor(el, root, isField) {
      for (let parent = el.parentNode; parent && parent !== root; parent = parent.parentNode) {
        if (isField(parent)) return true;
      }
      return false;
    }

    preview(field) {
      if (!field.children.length && !field.textContent.trim()) return '................';
      const text = node => node.nodeType === 1
        ? (node.localName === 'fillIn' ? this.preview(node) : Array.from(node.childNodes).map(text).join(''))
        : node.textContent;
      return Array.from(field.childNodes).map(text).join('');
    }

    validateInitial(htmlTable) {
      const actual = Array.from(htmlTable.querySelectorAll('span[data-fill-in-token]'))
        .map(el => el.dataset.fillInToken).join(',');
      if (actual !== Array.from(this.fields.keys()).join(',')) {
        throw new Error('The editor could not load all form fields.');
      }
    }

    /** Replace previews with plain text markers on a detached conversion copy. */
    prepare(htmlTable, liveTable) {
      const placeholders = root => Array.from(root.querySelectorAll('span[data-fill-in-token]'));
      const saved = placeholders(htmlTable);
      const live = placeholders(liveTable);
      const tokens = nodes => nodes.map(el => el.dataset.fillInToken).join(',');
      if (tokens(saved) !== tokens(live)) throw new Error('The editor could not preserve all form fields.');
      const expected = [];
      saved.forEach(el => {
        const token = el.dataset.fillInToken;
        if (!this.fields.has(token)) throw new Error('This form field belongs to another editing session.');
        expected.push(token);
        el.replaceWith(htmlTable.ownerDocument.createTextNode(token));
      });
      return expected;
    }

    /** Restore source nodes, preserving attributes, whitespace and child order. */
    restore(xml, expected) {
      const walker = xml.ownerDocument.createTreeWalker(xml, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      const found = [];
      const pattern = new RegExp(this.prefix + '[0-9]+END', 'g');
      nodes.forEach(node => {
        const text = node.nodeValue;
        let start = 0;
        const fragment = xml.ownerDocument.createDocumentFragment();
        for (const match of text.matchAll(pattern)) {
          const field = this.fields.get(match[0]);
          if (!field) throw new Error('Unknown form field marker.');
          fragment.append(text.slice(start, match.index), xml.ownerDocument.importNode(field, true));
          start = match.index + match[0].length;
          found.push(match[0]);
        }
        if (start) {
          fragment.append(text.slice(start));
          node.replaceWith(fragment);
        }
      });
      if (found.join(',') !== expected.join(',')) {
        throw new Error('Conversion could not preserve all form fields.');
      }
    }
  };
})(window);
