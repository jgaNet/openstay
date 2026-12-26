/**
 * French typography on the site, written once: in French, the space before « ! ? ; » is a narrow no-break space, the one before
 * « : » and inside « » a no-break space, so a sign never starts a line on its own (« Bon voyage » and, alone below it, « ! »). The
 * notices the server words follow the same rule (src/Contexts/Notifications/Infrastructure/FrenchTypography.ts). Two commands
 * keep the site in step:
 *
 *   yarn typo:apply   sets the spaces in the French pages of site/ (a page whose <html lang> is French: its text, the words of
 *                     its attributes a reader sees or hears, and the strings of its inline scripts) and in the French strings of
 *                     the site's scripts (site/*.js).
 *   yarn typo:check   refuses a page or a script whose French is not set so.
 *
 * Only a space already written is made to hold: none is added, so a time (10:00), an address (https://…) or a query (?api=)
 * stay as they are. Code is never touched: <pre>, <code> and <style> are left alone, a script's comments, its regular
 * expressions and its code are read as code (acorn), and only its strings are set. In a script, a string is French when it
 * reads as prose with such a sign (a word, a space, then the sign, or « followed by a space); an English string never has one.
 * The pages `yarn site:pages` writes when the site is published are not here.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SITE = join(ROOT, 'web', 'static');
const say = text => process.stdout.write(`${text}\n`);
const complain = text => process.stderr.write(`${text}\n`);

/** The folders `yarn site:pages` writes when the site is published (never committed). */
const GENERATED = ['logements', 'villes', 'etablissements', 'en/homes', 'en/cities', 'en/establishments'];

const NARROW = '\u202F';
const NO_BREAK = '\u00A0';

/** Text set as French sets it; `space` is what counts as the space before a sign (any white space in a page's text). */
export function frenchTypography(text, space = '[ \\u00A0\\u202F]') {
  return text
    .replace(new RegExp(`${space}+([!?;])`, 'g'), `${NARROW}$1`)
    .replace(new RegExp(`${space}+([:»])`, 'g'), `${NO_BREAK}$1`)
    .replace(new RegExp(`«${space}+`, 'g'), `«${NO_BREAK}`);
}

/** A string of a script is French prose with a sign to hold: a word, a space, then the sign; or « and a space. */
const PROSE = /\p{L}{2,}[.)…]?[ \u00A0\u202F]+[!?;:»]|«[ \u00A0\u202F]/u;

/** A script's strings set as French, wherever they read as French prose; its code, comments and regular expressions as they were. */
export function typesetScript(source) {
  let ast;
  try {
    ast = parse(source, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true });
  } catch {
    ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  }
  const spans = [];
  const visit = node => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'Literal' && typeof node.value === 'string') spans.push([node.start + 1, node.end - 1]);
    if (node.type === 'TemplateElement') spans.push([node.start, node.end]);
    for (const value of Object.values(node))
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
  };
  visit(ast);
  let out = source;
  for (const [start, end] of spans.sort((a, b) => b[0] - a[0])) {
    const raw = out.slice(start, end);
    if (!PROSE.test(raw)) continue;
    out = out.slice(0, start) + frenchTypography(raw) + out.slice(end);
  }
  return out;
}

/** The attributes whose words a reader sees or hears. */
const SAID = /(\s(?:alt|title|placeholder|aria-label|content)=")([^"]*)(")/g;

/** A French page set as French: its text, its said attributes, its inline scripts' French strings; <pre>, <code>, <style> as they are. */
export function typesetPage(html) {
  const parts = html.split(/(<(script|style|pre|code)\b[^>]*>[\s\S]*?<\/\2>)/i);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i % 3 === 2) continue; // the tag's name, captured by the split
    if (i % 3 === 1) {
      const script = /^(<script\b[^>]*>)([\s\S]*?)(<\/script>)$/i.exec(part);
      if (script && !/type="application\/(ld\+)?json"/i.test(script[1]) && !/\bsrc=/i.test(script[1]))
        out += script[1] + typesetScript(script[2]) + script[3];
      else out += part;
      continue;
    }
    out += part
      .split(/(<!--[\s\S]*?-->|<[^>]+>)/)
      .map((piece, j) => {
        if (j % 2 === 0) return frenchTypography(piece, '\\s');
        if (piece.startsWith('<!--')) return piece;
        return piece.replace(SAID, (_, open, words, close) => open + frenchTypography(words) + close);
      })
      .join('');
  }
  return out;
}

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    const name = relative(SITE, path);
    if (entry.isDirectory()) return GENERATED.includes(name) ? [] : files(path);
    return [path];
  });
}

/** The site's files this tool sets, with how: a French page, or a script of the site's own. */
function targets() {
  return files(SITE).flatMap(path => {
    if (path.endsWith('.html')) {
      const lang = /<html\b[^>]*\blang="([^"]*)"/i.exec(readFileSync(path, 'utf8'))?.[1] ?? '';
      return lang.toLowerCase().startsWith('fr') ? [{ path, set: typesetPage }] : [];
    }
    if (path.endsWith('.js') && dirname(path) === SITE) return [{ path, set: typesetScript }];
    return [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (mode !== 'apply' && mode !== 'check') {
    complain('usage: node typo/typo.mjs apply|check');
    process.exit(2);
  }
  let stale = 0;
  const all = targets();
  for (const { path, set } of all) {
    const name = relative(ROOT, path);
    const text = readFileSync(path, 'utf8');
    const next = set(text);
    if (text === next) continue;
    if (mode === 'apply') {
      writeFileSync(path, next);
      say(`wrote ${name}`);
    } else {
      complain(`${name}: a space before ! ? ; : » or after « may break the line; run yarn typo:apply`);
      stale += 1;
    }
  }
  if (stale) process.exit(1);
  if (mode === 'check') say(`typo: ${all.length} French pages and scripts keep their signs with their words`);
}
