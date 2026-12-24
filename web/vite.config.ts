import { readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

const SRC = fileURLToPath(new URL('./src', import.meta.url));
const PAGES = readdirSync(`${SRC}/pages`).filter(name => existsSync(`${SRC}/pages/${name}/index.tsx`));
const ENTRY = 'akoste-page:';

/** One entry for each page of src/pages/: the page, drawn by `mount` as soon as its module runs. */
function pages(): Plugin {
  return {
    name: 'akoste-pages',
    resolveId: id => (id.startsWith(ENTRY) ? `\0${id}` : null),
    load: id =>
      id.startsWith(`\0${ENTRY}`)
        ? `import Page from '@web/pages/${id.slice(ENTRY.length + 1)}/index.tsx';\nimport { mount } from '@web/mount';\nmount(Page);\n`
        : null,
  };
}

/**
 * The web client in React (Preact, the same API in 4 kB), built beside the site it replaces (ADR 231): an entry for each page,
 * `app/<page>.js`, and the components they share in chunks. `web/build.mjs` writes the documents.
 */
export default defineConfig({
  plugins: [preact(), pages()],
  // The client is served under /v2/, and at the root once it replaces the site: its scripts find each other where they are.
  base: './',
  resolve: { alias: { '@web': SRC } },
  build: {
    outDir: fileURLToPath(new URL('./dist/app', import.meta.url)),
    emptyOutDir: true,
    sourcemap: true,
    target: 'es2022',
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: Object.fromEntries(PAGES.map(name => [name, `${ENTRY}${name}`])),
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'shared/[name]-[hash].js',
        assetFileNames: 'shared/[name]-[hash][extname]',
      },
    },
  },
});
