// Builds the views of the assistant (MCP Apps, ADR 135) from their React sources (ADR 232): each web/src/views/<name>/ holds
// the view's document (shell.html: its head, its styles, the skeleton it shows before it draws) and its component (index.tsx,
// which calls akosteView). The component, the client's components it draws with and the bridge are bundled into one script,
// written into the document where it says <script data-view></script>, and the document is written as mcp-apps/<name>.html, the
// file the server serves: one document that loads nothing, what every view shares (shared/view.css, the site's ink stamps)
// still inlined by the server where the document names it. The files written are committed, so that the server, its image and its
// tests read them as they are; `--check` builds them in memory and fails if one differs from what is committed.
// `node web/views.mjs [--check] [<name> …]`; `yarn views:build`, `yarn views:check`.
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import preact from '@preact/preset-vite';
import { build } from 'vite';

const WEB = dirname(fileURLToPath(import.meta.url));
const ROOT = join(WEB, '..');
const SOURCES = join(WEB, 'src', 'views');
const OUT = join(ROOT, 'mcp-apps');

/** What a view never holds: markup written into the page from a string, or code made from one. */
const FORBIDDEN = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/;
/** Nor, in its own sources, Preact's way of writing markup from a string. */
const FORBIDDEN_IN_SOURCES = new RegExp(`${FORBIDDEN.source}|dangerouslySetInnerHTML`);

/**
 * A view builds its DOM from text only (ADR 135): its own sources never write markup from a string (refused here), and Preact's
 * one way of doing it, `dangerouslySetInnerHTML`, which no source uses, writes text in the views' bundle, never markup.
 */
function textOnly() {
  return {
    name: 'akoste-text-only',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0];
      if (file.includes(`${sep}node_modules${sep}preact${sep}`)) return code.replace(/\binnerHTML\b/g, 'textContent');
      if (file.includes(`${sep}node_modules${sep}`) || file.startsWith('\0')) return null;
      const found = FORBIDDEN_IN_SOURCES.exec(code);
      if (found)
        throw new Error(`${relative(ROOT, file)}: a view builds its DOM from text only, never with ${found[0]}`);
      return null;
    },
  };
}

async function bundle(name) {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    root: WEB,
    plugins: [textOnly(), preact()],
    resolve: { alias: { '@web': join(WEB, 'src') } },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false,
      minify: false,
      sourcemap: false,
      target: 'es2022',
      modulePreload: false,
      rollupOptions: {
        input: join(SOURCES, name, 'index.tsx'),
        output: { format: 'iife', inlineDynamicImports: true, entryFileNames: `${name}.js` },
      },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap(each => each.output);
  const chunk = outputs.find(output => output.type === 'chunk');
  if (!chunk || outputs.length !== 1) throw new Error(`${name}: a view is one script, and nothing else`);
  return chunk.code.trimEnd();
}

/** The document of a view: its shell, with its script where it says, and a word on where it comes from. */
export async function view(name) {
  const shell = await readFile(join(SOURCES, name, 'shell.html'), 'utf8');
  const code = await bundle(name);
  if (/<\/script/i.test(code))
    throw new Error(`${name}: the script says </script>, which would end it in the document`);
  if (FORBIDDEN.test(code)) throw new Error(`${name}: the bundle writes markup from a string`);
  const slot = '<script data-view></script>';
  if (shell.split(slot).length !== 2) throw new Error(`${name}: shell.html says ${slot} once`);
  const built = shell.replace(slot, () => `<script>\n${code}\n</script>`);
  return built.replace(
    /^<!doctype html>\n/i,
    match =>
      `${match}<!-- Built by \`yarn views:build\` from web/src/views/${name}/ (ADR 232): edit the view there, never here. -->\n`,
  );
}

export async function names() {
  return (await readdir(SOURCES, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && existsSync(join(SOURCES, entry.name, 'index.tsx')))
    .map(entry => entry.name)
    .sort();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const wanted = args.filter(arg => !arg.startsWith('--'));
  const all = await names();
  const unknown = wanted.filter(name => !all.includes(name));
  if (unknown.length) throw new Error(`no view in web/src/views/ named ${unknown.join(', ')}`);
  const stale = [];
  for (const name of wanted.length ? wanted : all) {
    const html = await view(name);
    const path = join(OUT, `${name}.html`);
    if (check) {
      if (!existsSync(path) || (await readFile(path, 'utf8')) !== html) stale.push(relative(ROOT, path));
    } else await writeFile(path, html);
  }
  if (stale.length) {
    process.stderr.write(
      `Not built from web/src/views/ as they are: ${stale.join(', ')}. Run yarn views:build and commit.` + '\n',
    );
    process.exit(1);
  }
  process.stdout.write(check ? 'views: every view is built from its sources\n' : 'views: built\n');
}
