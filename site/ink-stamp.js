// The ink stamp of a completed stay (ADR 145, 146), and the welcome stamp every passport opens with (ADR 145): one of ten shapes, inked by hand, the city, the country when there is room,
// the appreciation its host gave on the band and the month in small where the shape has room (on the band when there is no
// appreciation). Drawn as SVG in currentColor, so the page's ink classes colour it, and built node by node from text, never
// from markup. Shared by the passport page, the passport views, which inline this file (mcp-apps/…, apps.ts), and the welcome
// email, whose server runs it where there is no page and sends the welcome stamp as an image (WelcomeStampImage.ts).
(function (root) {
  'use strict';

  // The emoji of each appreciation a host may give (ADR 146); its words are the page's.
  const SIGNS = {
    exemplary: '🏅',
    careful: '🧺',
    spotless: '✨',
    quiet: '🤫',
    'follows-house-rules': '📜',
    'on-time': '⏰',
    'great-communicator': '💬',
    'easy-going': '🌿',
    'self-sufficient': '🧭',
    warm: '☀️',
    fun: '🎉',
    'bon-vivant': '🍷',
    curious: '🔎',
    thoughtful: '💐',
    'welcome-back': '🔑',
    'lovely-family': '👨‍👩‍👧',
  };
  const SHAPES = ['circle', 'scallop', 'octagon', 'frame', 'oval', 'hexagon', 'shield', 'diamond', 'visa', 'triangle'];
  const SVG = 'http://www.w3.org/2000/svg';

  // A stamp's shape, ink and tilt come from its stay, so the same stay is always inked the same way.
  const hash = text => [...String(text)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
  const length = text => (segmenter ? [...segmenter.segment(text)].length : [...text].length);
  let next = 0;

  // One SVG node: its attributes, then its children (nodes) or its text. In a page, an element; where there is no page (the
  // server, which draws the welcome stamp of the welcome email, ADR 145), the same node as plain data, which `markup` writes.
  const svg = (tag, attributes = {}, content = []) => {
    const kept = Object.entries(attributes).filter(([, value]) => value !== null);
    if (typeof document === 'undefined')
      return { tag, attributes: kept.map(([name, value]) => [name, String(value)]), content };
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of kept) node.setAttribute(name, String(value));
    if (typeof content === 'string') node.textContent = content;
    else node.append(...content);
    return node;
  };
  const escapeXml = value =>
    String(value).replace(
      /[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  // A node drawn where there is no page, written as an SVG document's text, every word escaped.
  const markup = node => {
    const attributes = node.attributes.map(([name, value]) => ` ${name}="${escapeXml(value)}"`).join('');
    const open = node.tag === 'svg' ? `svg xmlns="${SVG}"${attributes}` : `${node.tag}${attributes}`;
    const inside = typeof node.content === 'string' ? escapeXml(node.content) : node.content.map(markup).join('');
    return `<${open}>${inside}</${node.tag}>`;
  };
  const round = value => Number(value.toFixed(1));
  const poly = (n, r, turn = 0) =>
    Array.from({ length: n }, (_, i) => {
      const a = turn + (i * 2 * Math.PI) / n;
      return `${round(80 + r * Math.cos(a))},${round(80 + r * Math.sin(a))}`;
    }).join(' ');
  const scallop = (r, bumps = 22, depth = 5) => {
    let d = '';
    for (let i = 0; i <= 360; i += 3) {
      const a = (i * Math.PI) / 180;
      const rr = r - depth / 2 + (depth / 2) * Math.cos(bumps * a);
      d += `${i ? 'L' : 'M'}${round(80 + rr * Math.cos(a))} ${round(80 + rr * Math.sin(a))} `;
    }
    return d + 'Z';
  };
  const text = (y, size, words, extra = {}) =>
    svg('text', { x: 80, y: round(y), 'font-size': round(size), ...extra }, words);
  // The size at which a line of capitals fills at most `max` units, never above `base`.
  const fit = (words, max, base, spacing = 1.5) =>
    Math.min(base, (max - length(words) * spacing) / (length(words) * 0.74));
  const circle = (r, width, dashed) =>
    svg('circle', { cx: 80, cy: 80, r, 'stroke-width': width, 'stroke-dasharray': dashed || null });
  const path = (d, width, dashed) => svg('path', { d, 'stroke-width': width, 'stroke-dasharray': dashed || null });
  const polygon = (points, width, dashed) =>
    svg('polygon', { points, 'stroke-width': width, 'stroke-dasharray': dashed || null });

  // The edge and the inside of one stamp. `city` and `country` (may be empty) in capitals, `band` (the appreciation, or the
  // month), `small` (the month in small, or null when it is already on the band); `id` keeps the arcs of two stamps apart.
  function shape(kind, id, city, country, band, small) {
    const date = (y, size = 7.5) =>
      small ? [text(y, size, small, { 'letter-spacing': 1.5, 'font-weight': 700 })] : [];
    let wrapped = false;
    const ribbon = (y, w = 92, h = 20) => {
      let size = Math.min(11, (w - 8) / (length(band) * 0.7));
      let lines = [band];
      wrapped = false;
      if (size < 8.5) {
        const words = band.split(' ');
        let best = null;
        for (let k = 1; k < words.length; k++) {
          const pair = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
          const longest = Math.max(...pair.map(length));
          if (!best || longest < best.longest) best = { longest, pair };
        }
        if (best) {
          lines = best.pair;
          size = Math.min(11, (w - 8) / (best.longest * 0.7));
          h += size + 1;
          wrapped = true;
        }
      }
      const top = y + h / 2 - ((lines.length - 1) * (size + 1)) / 2 + size * 0.36;
      return [
        svg('rect', { x: 80 - w / 2, y, width: w, height: round(h), rx: 2 }),
        ...lines.map((line, i) => text(top + i * (size + 1), size, line, { class: 'on-ink', 'letter-spacing': 0.5 })),
      ];
    };
    const countryLine = (y, max) =>
      country ? [text(y, fit(country, max * 0.8, 8.5, 2), country, { 'font-weight': 600, 'letter-spacing': 2 })] : [];
    // The city, the band below it, and the country below that when the band kept to one line.
    const straight = ([yc, yp, max = 110, base = 15], band) => {
      const drawn = ribbon(...band);
      return [
        text(yc, fit(city, max, base), city, { 'letter-spacing': 1.5 }),
        ...(wrapped ? [] : countryLine(yp, max)),
        ...drawn,
      ];
    };
    const arcs = (top, bottom, base = 15) => [
      svg('defs', {}, [
        svg('path', { id: `${id}t`, d: `M ${80 - top} 80 A ${top} ${top} 0 0 1 ${80 + top} 80` }),
        svg('path', { id: `${id}b`, d: `M ${80 - bottom} 80 A ${bottom} ${bottom} 0 0 0 ${80 + bottom} 80` }),
      ]),
      svg('text', { 'font-size': length(city) > 12 ? 10.5 : base, 'letter-spacing': 2 }, [
        svg('textPath', { href: `#${id}t`, startOffset: '50%' }, city),
      ]),
      ...(country
        ? [
            svg('text', { 'font-size': 8.5, 'letter-spacing': 2, 'font-weight': 600, dy: 7 }, [
              svg('textPath', { href: `#${id}b`, startOffset: '50%' }, country),
            ]),
          ]
        : []),
    ];
    const header = (y, size, words) => [text(y, size, words, { 'letter-spacing': 2 })];
    const stars = y => [text(y, 9, '★ ★ ★')];
    switch (kind) {
      case 'circle':
        return {
          edge: [circle(74, 4), circle(66, 1.5), circle(40, 1.5, '3 3')],
          inside: [...arcs(50, 52), ...(small ? date(75) : stars(76)), ...ribbon(81)],
        };
      case 'scallop':
        return {
          edge: [path(scallop(76), 3), circle(62, 1.5)],
          inside: [...arcs(46, 48, 14), ...ribbon(70), ...date(104)],
        };
      case 'octagon':
        return {
          edge: [polygon(poly(8, 76, Math.PI / 8), 4), polygon(poly(8, 67, Math.PI / 8), 1.5)],
          inside: [...header(50, 8, `✦ ${small || 'AKOSTE'} ✦`), ...straight([72, 122, 104], [84])],
        };
      case 'frame':
        return {
          edge: [
            svg('rect', { x: 6, y: 28, width: 148, height: 104, rx: 6, 'stroke-width': 4 }),
            svg('rect', { x: 13, y: 35, width: 134, height: 90, rx: 3, 'stroke-width': 1.5 }),
            svg('line', { x1: 13, y1: 56, x2: 147, y2: 56, 'stroke-width': 1.5 }),
          ],
          inside: [
            ...header(51, 9, small ? `AKOSTE · ${small}` : 'AKOSTE'),
            ...straight([80, 118, 124, 17], [88, 100, 20]),
          ],
        };
      case 'oval':
        return {
          edge: [
            svg('ellipse', { cx: 80, cy: 80, rx: 76, ry: 56, 'stroke-width': 4 }),
            svg('ellipse', { cx: 80, cy: 80, rx: 67, ry: 48, 'stroke-width': 1.5 }),
          ],
          inside: [...date(48), ...straight([68, 112, 104, 15], [76, 96, 20])],
        };
      case 'hexagon':
        return {
          edge: [polygon(poly(6, 76), 4), polygon(poly(6, 66), 1.5, '4 3')],
          inside: [...date(46), ...straight([66, 114, 100], [76, 96])],
        };
      case 'shield':
        return {
          edge: [
            path('M80 6 L146 26 L146 74 Q146 126 80 154 Q14 126 14 74 L14 26 Z', 4),
            path('M80 15 L137 32 L137 74 Q137 119 80 144 Q23 119 23 74 L23 32 Z', 1.5),
          ],
          inside: [...(small ? date(46) : stars(44)), ...straight([66, 112, 96, 14], [76, 88])],
        };
      case 'diamond':
        return {
          edge: [polygon('80,4 156,80 80,156 4,80', 4), polygon('80,16 144,80 80,144 16,80', 1.5)],
          inside: [...date(48, 7), ...straight([66, 112, 90, 13], [72, 84, 18])],
        };
      case 'visa':
        return {
          edge: [
            path(
              'M22 20 H138 A16 16 0 0 0 154 36 V124 A16 16 0 0 0 138 140 H22 A16 16 0 0 0 6 124 V36 A16 16 0 0 0 22 20 Z',
              4,
            ),
            path(
              'M26 28 H134 A12 12 0 0 0 146 40 V120 A12 12 0 0 0 134 132 H26 A12 12 0 0 0 14 120 V40 A12 12 0 0 0 26 28 Z',
              1.5,
              '4 3',
            ),
          ],
          inside: [...header(52, 9, small ? `VISA · ${small}` : 'VISA'), ...straight([78, 120, 120, 16], [88, 100])],
        };
      default:
        return {
          edge: [polygon('80,6 156,146 4,146', 4), polygon('80,22 143,138 17,138', 1.5)],
          inside: [...date(84, 7), ...straight([100, 130, 80, 12], [106, 76, 16])],
        };
    }
  }

  /**
   * One stamp: `key` (the stay, for its shape, ink and tilt), `city`, `country` (its name, or empty), `month` (short, « nov.
   * 2026 »), `appreciation` (its code, or null) and `words` (the appreciation in the page's language, or null), `locale`.
   * Answers the SVG element, what it says in words (its accessible name), its shape, its ink (0 to 4) and its tilt in degrees.
   */
  function inkStamp({ key, city, country = '', month, appreciation = null, words = null, locale }) {
    const h = hash(key);
    const kind = SHAPES[h % SHAPES.length];
    const up = value => String(value).toLocaleUpperCase(locale);
    const band = words ? `${SIGNS[appreciation] || '★'} ${up(words)}` : up(month);
    const id = `ink-stamp-${++next}`;
    const drawn = shape(kind, id, up(city), country ? up(country) : '', band, words ? up(month) : null);
    const label = [city, country, words, month].filter(Boolean).join(', ');
    const rough = `url(#${id}-rough)`;
    const element = svg('svg', { viewBox: '0 0 160 160', role: 'img', 'aria-label': label }, [
      svg('filter', { id: `${id}-rough` }, [
        svg('feTurbulence', { type: 'fractalNoise', baseFrequency: 0.9, numOctaves: 2, seed: h % 9, result: 'noise' }),
        svg('feDisplacementMap', { in: 'SourceGraphic', in2: 'noise', scale: 2.2 }),
        svg('feComponentTransfer', {}, [svg('feFuncA', { type: 'discrete', tableValues: '0 1 1 1 1 0.85 1 1' })]),
      ]),
      svg('g', { filter: rough, fill: 'none', stroke: 'currentColor' }, drawn.edge),
      svg('g', { filter: rough, fill: 'currentColor', 'font-weight': 800, 'text-anchor': 'middle' }, drawn.inside),
    ]);
    return { svg: element, label, kind, ink: (h >> 4) % 5, tilt: ((h >> 7) % 19) - 9 };
  }

  // A star of `n` points between the radii `outer` and `inner`: the edge of the welcome stamp, which no stay's stamp has.
  const star = (n, outer, inner) =>
    Array.from({ length: n * 2 }, (_, i) => {
      const r = i % 2 ? inner : outer;
      const a = -Math.PI / 2 + (i * Math.PI) / n;
      return `${round(80 + r * Math.cos(a))},${round(80 + r * Math.sin(a))}`;
    }).join(' ');

  /**
   * The welcome stamp (ADR 145): the first stamp of every passport, dated the day it was stamped, as a real one is. Its shape is its
   * own (a star's edge, the words on arcs, the house of the logo, the date in the middle), so it is never taken for a stay's. `key` (the account, for its
   * tilt), `words` (« Bienvenue », in the page's language), `day` (the date, written in the page's language, « 11 déc. 2026 »),
   * `locale`. Answers what inkStamp answers, its shape `welcome` and its ink `welcome`.
   */
  function welcomeStamp({ key, words, day, locale }) {
    const h = hash(`welcome:${key}`);
    const up = value => String(value).toLocaleUpperCase(locale);
    const id = `ink-stamp-${++next}`;
    const label = [words, 'Akoste', day].join(', ');
    const rough = `url(#${id}-rough)`;
    const date = up(day);
    const element = svg('svg', { viewBox: '0 0 160 160', role: 'img', 'aria-label': label }, [
      svg('filter', { id: `${id}-rough` }, [
        svg('feTurbulence', { type: 'fractalNoise', baseFrequency: 0.9, numOctaves: 2, seed: h % 9, result: 'noise' }),
        svg('feDisplacementMap', { in: 'SourceGraphic', in2: 'noise', scale: 2.2 }),
        svg('feComponentTransfer', {}, [svg('feFuncA', { type: 'discrete', tableValues: '0 1 1 1 1 0.85 1 1' })]),
      ]),
      svg('g', { filter: rough, fill: 'none', stroke: 'currentColor' }, [
        polygon(star(24, 77, 70), 3),
        circle(64, 1.5),
        circle(38, 1.5, '3 3'),
      ]),
      svg('g', { filter: rough, fill: 'currentColor', 'font-weight': 800, 'text-anchor': 'middle' }, [
        svg('defs', {}, [
          svg('path', { id: `${id}t`, d: 'M 32 80 A 48 48 0 0 1 128 80' }),
          svg('path', { id: `${id}b`, d: 'M 30 80 A 50 50 0 0 0 130 80' }),
        ]),
        svg('text', { 'font-size': length(words) > 10 ? 11 : 13, 'letter-spacing': 2 }, [
          svg('textPath', { href: `#${id}t`, startOffset: '50%' }, up(words)),
        ]),
        svg('text', { 'font-size': 9, 'letter-spacing': 3, 'font-weight': 700, dy: 8 }, [
          svg('textPath', { href: `#${id}b`, startOffset: '50%' }, '✦ AKOSTE ✦'),
        ]),
        // brand:mark — the logo, inked as the rest: drawn by brand/brand.mjs from brand/mark-small.svg, never edited here.
        svg('g', { transform: 'translate(70.65 55.5) scale(0.55)' }, [
          svg('path', { d: 'M3 38V17a14 14 0 0 1 28 0v21', fill: 'none', stroke: 'currentColor', 'stroke-width': 4.4 }),
          svg('path', { d: 'M10 31a7 7 0 0 1 14 0z', fill: 'currentColor' }),
          svg('path', {
            d: 'M0 31h7M27 31h7M7 35.5h20',
            stroke: 'currentColor',
            'stroke-width': 3.2,
            fill: 'currentColor',
          }),
        ]),
        // brand:mark end
        svg('rect', { x: 36, y: 78, width: 88, height: 16, rx: 2 }),
        text(89.5, fit(date, 80, 10, 0.8), date, { class: 'on-ink', 'letter-spacing': 0.8 }),
      ]),
    ]);
    return { svg: element, label, kind: 'welcome', ink: 'welcome', tilt: (h % 13) - 6 };
  }

  root.OpenStayInkStamp = { inkStamp, welcomeStamp, markup, SIGNS };
})(typeof window === 'undefined' ? globalThis : window);
