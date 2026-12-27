import { options, render, type ComponentType } from 'preact';

/**
 * Draws a page of the React client (ADR 231) in its document's `<main data-app="…">`. Everything around it — the header, the
 * footer, the words of the page, api.js — is the document's, as on the site. Each page is an entry of its own, which the build
 * writes as `app/<page>.js`: its document loads it as a module, run, as the site's scripts were, before the page's `load`.
 */
// A page's effects run as soon as it is drawn (a microtask), not after the next frame: what the site's scripts did as they ran —
// listen to the address (`hashchange`), read the API, redirect to sign in — is done before anything else happens to the page.
options.requestAnimationFrame = callback => queueMicrotask(callback);

/**
 * A change of view inside a page starts at its top, as a new page does: the address's fragment that names no element of the page
 * (`#<id>` of a trip, a booking, a conversation: another view, drawn by the page) goes to the top; one that names an element (a
 * section, `#mine`) is the browser's to reach. A tab chosen below the fold brings its row of tabs back under the bar, so that its
 * part is read from its start. Going back to another page keeps where the person was there, as the browser does.
 */
export function topOnViewChange(win: Window = window): void {
  const doc = win.document;
  win.addEventListener('hashchange', () => {
    const id = decodeURIComponent(win.location.hash.slice(1));
    if (id && doc.getElementById(id)) return;
    win.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  });
  doc.addEventListener('click', event => {
    const tab = (event.target as Element | null)?.closest?.('[role="tab"]');
    const row = tab?.closest('[role="tablist"]') as HTMLElement | null;
    if (!row) return;
    queueMicrotask(() => {
      const bar = doc.querySelector('.bar')?.getBoundingClientRect().bottom ?? 0;
      if (row.getBoundingClientRect().top < bar)
        row.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
    });
  });
}

export function mount(Page: ComponentType): void {
  const main = document.querySelector<HTMLElement>('[data-app]');
  if (!main) return;
  topOnViewChange();
  // A part of the document taken over (page.json's `mount`) holds what the site wrote there, until its page draws it.
  main.replaceChildren();
  render(<Page />, main);
}
