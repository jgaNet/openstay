// The text of a terms version, as an administrator publishes it, read the way it is written: a title (#), articles (##), sections
// (###), paragraphs whose lines are wrapped, **bold** words, lists and tables. Every node is built from text, never from markup, so
// the text can say nothing but words. The articles are listed above the text, each a link to its place.
(() => {
  const inline = (parent, text) => {
    text.split(/(\*\*[^*]+\*\*)/).forEach(part => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        parent.append(strong);
      } else if (part) parent.append(part);
    });
    return parent;
  };
  const el = (tag, cls) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    return node;
  };
  const cells = line =>
    line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map(cell => cell.trim());

  window.renderTerms = (container, text, { prefix, contents }) => {
    container.replaceChildren();
    const articles = [];
    const body = el('div');
    const blocks = text
      .replace(/\r\n/g, '\n')
      .replace(/<!--[\s\S]*?-->/g, '')
      .split(/\n\s*\n/);
    for (const raw of blocks) {
      const lines = raw.split('\n').filter(line => line.trim() !== '');
      if (!lines.length) continue;
      const heading = /^(#{1,3})\s+(.*)$/.exec(lines[0]);
      if (heading) {
        const level = heading[1].length;
        const node = inline(
          el(level === 1 ? 'h3' : level === 2 ? 'h3' : 'h4', level === 1 ? 'terms-title' : ''),
          heading[2],
        );
        if (level === 2) {
          node.id = `${prefix}-${articles.length + 1}`;
          articles.push({ id: node.id, title: heading[2].replace(/\*\*/g, '') });
        }
        body.append(node);
        if (lines.length > 1) body.append(inline(el('p'), lines.slice(1).join(' ')));
        continue;
      }
      if (lines.every(line => line.trim().startsWith('|'))) {
        const rows = lines.filter(line => !/^\s*\|?\s*:?-{3,}/.test(line));
        const table = el('table', 'legal-table');
        const head = el('thead');
        const tr = el('tr');
        cells(rows[0]).forEach(cell => tr.append(inline(Object.assign(el('th'), { scope: 'col' }), cell)));
        head.append(tr);
        const tbody = el('tbody');
        rows.slice(1).forEach(row => {
          const line = el('tr');
          cells(row).forEach(cell => line.append(inline(el('td'), cell)));
          tbody.append(line);
        });
        table.append(head, tbody);
        const wrap = el('div', 'terms-table');
        wrap.append(table);
        body.append(wrap);
        continue;
      }
      if (lines.every(line => /^\s*[-*]\s+/.test(line) || /^\s{2,}\S/.test(line))) {
        const list = el('ul');
        for (const line of lines) {
          if (/^\s*[-*]\s+/.test(line)) list.append(inline(el('li'), line.replace(/^\s*[-*]\s+/, '')));
          else list.lastChild?.append(' ', ...inline(el('span'), line.trim()).childNodes);
        }
        body.append(list);
        continue;
      }
      body.append(inline(el('p'), lines.map(line => line.trim()).join(' ')));
    }
    if (articles.length > 1) {
      const toc = el('details', 'terms-contents');
      const summary = el('summary');
      summary.textContent = contents;
      const list = el('ul');
      articles.forEach(({ id, title }) => {
        const item = el('li');
        const link = el('a');
        link.href = `#${id}`;
        link.textContent = title;
        item.append(link);
        list.append(item);
      });
      toc.append(summary, list);
      container.append(toc);
    }
    container.append(...body.childNodes);
  };
})();
