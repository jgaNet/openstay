import { render, type ComponentType } from 'preact';

/**
 * The React client of the site (ADR 226): a document names its page (`<main data-app="…">`), and the page is loaded and drawn
 * there. Everything around it — the header, the footer, the words of the page, api.js — is the document's, as on the site.
 */
const PAGES = Object.fromEntries(
  Object.entries(import.meta.glob<{ default: ComponentType }>('./pages/*/index.tsx')).map(([path, load]) => [
    path.split('/')[2],
    load,
  ]),
);

const mount = document.querySelector<HTMLElement>('[data-app]');
const page = mount && PAGES[mount.dataset.app ?? ''];
if (mount && page) {
  void page().then(({ default: Page }) => render(<Page />, mount));
}
