/**
 * The product's brand, from one file: `brand/brand.json` says the name, the signature under the logo, the site's and the
 * API's domains, and the taglines of the pictures shared with a link. Two commands keep the tree in step with it:
 *
 *   yarn brand:apply   carries what changed in brand.json into every file: the name (and its capitals, and the French
 *                      and English articles that go with its first letter), the domains, the lockup drawn in every header,
 *                      and the shared pictures (og.png). It records what it applied in brand/applied.json.
 *   yarn brand:check   refuses a brand.json not yet applied, a lockup that is not the one brand.json draws, and a former
 *                      name still written somewhere.
 *
 * The name is replaced where it stands as a word, never inside an identifier (`window.OpenStay`, `OPENSTAY_TOKEN`,
 * `openstay-icon-256.png` stay as they are), and never in the decisions, the conventions or the guides (docs/,
 * conventions/, CLAUDE.md): those record what was true when they were written. See brand/README.md.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import opentype from 'opentype.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const read = path => readFileSync(join(ROOT, path), 'utf8');
const write = (path, text) => writeFileSync(join(ROOT, path), text);
const say = text => process.stdout.write(`${text}\n`);
const complain = text => process.stderr.write(`${text}\n`);

/** The files a brand may be written in: tracked text files, less the records and the brand's own folder. */
const EXCLUDED = [
  /^brand\//,
  /^docs\//,
  /^conventions\//,
  /^\.claude\//,
  /^vendor\//,
  /(^|\/)CLAUDE\.md$/,
  /^eslint\.config\.js$/,
  /^yarn\.lock$/,
  /\.tsbuildinfo$/,
  /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|zip)$/i,
];
function files() {
  return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(path => path && !EXCLUDED.some(rule => rule.test(path)));
}

// ---------------------------------------------------------------------------------------------------------------------
// The lockup: the arch, the name in Barlow Condensed 700 outlined, the quay under it, the signature under the quay's end.
// Decided with the owner: capitals 15 units high (the arch is 34 × 38), tracking 0.10 em with the font's own spacing,
// 5.5 units of air after the arch, 1.6 between the baseline and the quay; the signature in Barlow Condensed 600,
// capitals 4.4 units high, tracking 0.22 em, right-aligned under the quay's end.

const FONTS = {
  600: opentype.loadSync(join(ROOT, 'brand/fonts/BarlowCondensed-SemiBold.ttf')),
  700: opentype.loadSync(join(ROOT, 'brand/fonts/BarlowCondensed-Bold.ttf')),
};
const round = n => +n.toFixed(2);

function setText(text, weight, cap, tracking) {
  const font = FONTS[weight];
  const size = cap / (font.tables.os2.sCapHeight / font.unitsPerEm);
  const scale = size / font.unitsPerEm;
  const glyphs = [...text].map(ch => font.charToGlyph(ch));
  const pos = [];
  let x = 0;
  for (const glyph of glyphs) {
    pos.push(x);
    x += glyph.advanceWidth * scale + tracking * size;
  }
  const boxes = glyphs.map(glyph => glyph.getBoundingBox());
  const inkLeft = Math.min(...boxes.map((box, i) => (box.x1 ? pos[i] + box.x1 * scale : Infinity)));
  const inkRight = Math.max(...boxes.map((box, i) => pos[i] + box.x2 * scale));
  const path = (x0, baseline) =>
    glyphs.map((glyph, i) => glyph.getPath(x0 + pos[i], baseline, size).toPathData(1)).join('');
  return { inkLeft, inkRight, path, size };
}

/** The lockup as every header draws it, in the text's colour (`currentColor`), with the lantern in its yellow. */
export function lockup({ name, signature }) {
  const baseline = 31 - 1.2 - 1.6;
  const word = setText(name.toUpperCase(), 700, 15, 0.1);
  const x0 = 32.6 + 5.5 - word.inkLeft;
  const end = x0 + word.inkRight;
  let height = 40;
  let byline = '';
  if (signature) {
    const sign = setText(signature, 600, 4.4, 0.22);
    byline = `<path d="${sign.path(end - sign.inkRight, 38)}" fill="currentColor"/>`;
    height = Math.max(height, Math.ceil(38 + 0.25 * sign.size));
  }
  return (
    `<svg viewBox="0 0 ${round(end + 0.6)} ${height}" aria-hidden="true">` +
    '<path d="M3 38V17a14 14 0 0 1 28 0v21" fill="none" stroke="currentColor" stroke-width="3.2"/>' +
    '<path d="M10 31a7 7 0 0 1 14 0z" fill="#f5b800"/>' +
    `<path d="M0 31h7M7 35.5h20M27 31H${round(end)}" stroke="currentColor" stroke-width="2.4"/>` +
    `<path d="${word.path(x0, baseline)}" fill="currentColor"/>${byline}</svg>`
  );
}

/** Every lockup written in a file: the drawing that starts with the arch in the text's colour. */
const LOCKUP =
  /<svg viewBox="0 0 [\d.]+ \d+" aria-hidden="true"><path d="M3 38V17a14 14 0 0 1 28 0v21" fill="none" stroke="currentColor" stroke-width="3\.2"\/>[\s\S]*?<\/svg>/g;

// ---------------------------------------------------------------------------------------------------------------------
// The name as a word.

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Before the name: the start, or anything that is not part of an identifier or a member (`.`); or a `\n` in a string. */
const BEFORE = String.raw`(?<=^|[^\p{L}\p{N}_$.\\]|\\[nt])`;
/** After the name: anything that does not go on with an identifier or a member access. */
const AFTER = String.raw`(?![\p{L}\p{N}_$])(?!\.[\p{L}])(?!\?\.)`;
const word = name => new RegExp(BEFORE + escape(name) + AFTER, 'gmu');
const vowel = name => /^[aeiouyàâäéèêëîïôöùûüœæ]/iu.test(name);

/**
 * The text with one name in place of another, wherever it stands as a word, in its own case and in capitals; the French
 * elision (d’, qu’) and the English article (a, an) follow the new name's first letter.
 */
export function rename(text, from, to) {
  const ahead = `(?=${escape(from)}${AFTER})`;
  const start = String.raw`(?<=^|[^\p{L}\p{N}_$])`;
  if (vowel(from) && !vowel(to)) {
    const full = { d: 'de', D: 'De', qu: 'que', Qu: 'Que' };
    text = text.replace(new RegExp(`${start}(d|D|qu|Qu)['’]${ahead}`, 'gmu'), (_, article) => `${full[article]} `);
    text = text.replace(new RegExp(`${start}(a|A)n ${ahead}`, 'gmu'), '$1 ');
  } else if (!vowel(from) && vowel(to)) {
    const elided = { de: 'd’', De: 'D’', que: 'qu’', Que: 'Qu’' };
    text = text.replace(new RegExp(`${start}(de|De|que|Que) ${ahead}`, 'gmu'), (_, article) => elided[article]);
    text = text.replace(new RegExp(`${start}(a|A) ${ahead}`, 'gmu'), '$1n ');
  }
  // In a link's query (`connectorName=Akoste`) the name is a parameter's value, percent-encoded.
  const query = new RegExp(String.raw`(?<=[?&][\w.-]+=)${escape(encodeURIComponent(from))}(?![\w%])`, 'gu');
  text = text.replace(query, encodeURIComponent(to));
  text = text.replace(word(from), to);
  if (from.toUpperCase() !== from) text = text.replace(word(from.toUpperCase()), to.toUpperCase());
  return text;
}

// ---------------------------------------------------------------------------------------------------------------------
// The pictures shared with a link, drawn in the charter: the lockup, the tagline, the open arch with its 0 %.

async function drawPictures(brand) {
  const { chromium } = await import('playwright');
  const mark = lockup(brand).replace('<svg ', '<svg style="color:#F3EFE6;height:64px;width:auto;display:block" ');
  const page = t => `<!doctype html><html><head>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..500;1,9..144,300..500&family=Inter:wght@400;500;600&display=block">
<style>body{margin:0;width:1200px;height:630px;background:#0B2433;color:#F3EFE6;font-family:Inter;position:relative;overflow:hidden}.d{font-family:Fraunces;letter-spacing:-.02em}</style></head><body>
<div style="position:absolute;left:80px;top:56px">${mark}</div>
<h1 class="d" style="position:absolute;left:80px;top:160px;width:640px;margin:0;font-size:78px;line-height:.98;font-weight:350">${t.headline}<br><em style="font-weight:300;color:#9CC5CC">${t.fall}</em></h1>
<p style="position:absolute;left:80px;top:430px;width:600px;margin:0;font-size:26px;line-height:1.45;color:#C9D6DA">${t.lead}</p>
<p style="position:absolute;left:80px;bottom:52px;margin:0;font-size:20px;color:#9CC5CC">${brand.site}</p>
<svg style="position:absolute;right:40px;bottom:0" width="400" height="510" viewBox="0 0 440 560"><path d="M20 560V220a200 200 0 0 1 400 0v340z" fill="#123447"/><path d="M48 560V224a172 172 0 0 1 344 0v336z" fill="#9CC5CC"/><circle cx="220" cy="356" r="96" fill="#F5B800" opacity=".22"/><path d="M150 356a70 70 0 0 1 140 0z" fill="#F5B800"/><rect x="48" y="356" width="344" height="204" fill="#1B4A61"/><path d="M48 418h344" stroke="#9CC5CC" stroke-width="3" stroke-dasharray="26 18"/><path d="M48 458h344" stroke="#2C6680" stroke-width="3" stroke-dasharray="40 22" stroke-dashoffset="12"/><path d="M150 372h140" stroke="#F5B800" stroke-width="4" stroke-linecap="round" opacity=".7"/><path d="M190 392h60" stroke="#F5B800" stroke-width="4" stroke-linecap="round" opacity=".45"/><text x="220" y="520" text-anchor="middle" font-family="Fraunces" font-size="64" fill="#F3EFE6">0 %</text></svg>
</body></html>`;
  const browser = await chromium.launch();
  const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [file, language] of [
    ['site/og.png', 'fr'],
    ['site/en/og.png', 'en'],
  ]) {
    await tab.setContent(page(brand.tagline[language]), { waitUntil: 'networkidle' });
    await tab.evaluate(() => document.fonts.ready);
    await tab.screenshot({ path: join(ROOT, file) });
  }
  await browser.close();
}

// ---------------------------------------------------------------------------------------------------------------------

const brand = JSON.parse(read('brand/brand.json'));
const applied = JSON.parse(read('brand/applied.json'));
const { former = [], ...appliedBrand } = applied;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function apply({ pictures }) {
  const mark = lockup(brand);
  const renamed = brand.name !== appliedBrand.name;
  const changed = [];
  for (const path of files()) {
    const before = read(path);
    let text = before;
    if (renamed) text = rename(text, appliedBrand.name, brand.name);
    if (brand.site !== appliedBrand.site) text = text.split(appliedBrand.site).join(brand.site);
    if (brand.api !== appliedBrand.api) text = text.split(appliedBrand.api).join(brand.api);
    text = text.replace(LOCKUP, mark);
    if (text !== before) {
      write(path, text);
      changed.push(path);
    }
  }
  // A longer name can push a line past the width: the changed files are formatted as the checks expect them.
  if (changed.length)
    execFileSync('npx', ['prettier', '--write', '--ignore-unknown', '--log-level', 'warn', ...changed], {
      cwd: ROOT,
      stdio: 'inherit',
    });
  const redraw =
    pictures ||
    renamed ||
    brand.signature !== appliedBrand.signature ||
    brand.site !== appliedBrand.site ||
    !same(brand.tagline, appliedBrand.tagline);
  if (redraw) await drawPictures(brand);
  const formerNames = renamed
    ? [...new Set([...former, appliedBrand.name])].filter(name => name !== brand.name)
    : former;
  write('brand/applied.json', `${JSON.stringify({ ...brand, former: formerNames }, null, 2)}\n`);
  say(`brand: ${changed.length} file(s) changed${redraw ? ', og.png redrawn' : ''}.`);
  if (renamed || brand.site !== appliedBrand.site)
    say(
      'Still by hand: the DNS and the certificate of a new domain, the charter in the design canvas, and the legal ' +
        'texts already accepted (docs/legal), which keep the name they were accepted under. Read the diff before committing.',
    );
}

function check() {
  const errors = [];
  if (!same(brand, appliedBrand))
    errors.push('brand/brand.json differs from what the tree carries: run `yarn brand:apply`.');
  const mark = lockup(appliedBrand);
  const formers = former.flatMap(name => [name, name.toUpperCase()]).map(name => [name, word(name)]);
  let lockups = 0;
  for (const path of files()) {
    const text = read(path);
    for (const found of text.match(LOCKUP) ?? []) {
      lockups += 1;
      if (found !== mark)
        errors.push(`${path}: a lockup that is not the one brand.json draws: run \`yarn brand:apply\`.`);
    }
    for (const [name, pattern] of formers)
      for (const match of text.matchAll(pattern))
        errors.push(`${path}:${text.slice(0, match.index).split('\n').length}: the former name "${name}".`);
  }
  if (lockups === 0) errors.push('No lockup found: the headers should draw the one brand.json describes.');
  if (errors.length) {
    complain(errors.slice(0, 50).join('\n') + (errors.length > 50 ? `\n… and ${errors.length - 50} more` : ''));
    process.exit(1);
  }
  say(`✓ brand: ${appliedBrand.name} applied, ${lockups} lockup(s) drawn as brand.json says, no former name left.`);
}

const [command, ...flags] = process.argv.slice(2);
if (command === 'apply') await apply({ pictures: flags.includes('--pictures') });
else if (command === 'check') check();
else if (command === 'lockup') process.stdout.write(lockup(brand));
else {
  complain('usage: node brand/brand.mjs apply [--pictures] | check | lockup');
  process.exit(2);
}
