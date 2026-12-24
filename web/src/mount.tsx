import { options, render, type ComponentType } from 'preact';

/**
 * Draws a page of the React client (ADR 231) in its document's `<main data-app="…">`. Everything around it — the header, the
 * footer, the words of the page, api.js — is the document's, as on the site. Each page is an entry of its own, which the build
 * writes as `app/<page>.js`: its document loads it as a module, run, as the site's scripts were, before the page's `load`.
 */
// A page's effects run as soon as it is drawn (a microtask), not after the next frame: what the site's scripts did as they ran —
// listen to the address (`hashchange`), read the API, redirect to sign in — is done before anything else happens to the page.
options.requestAnimationFrame = callback => queueMicrotask(callback);

export function mount(Page: ComponentType): void {
  const main = document.querySelector<HTMLElement>('[data-app]');
  if (!main) return;
  // A part of the document taken over (page.json's `mount`) holds what the site wrote there, until its page draws it.
  main.replaceChildren();
  render(<Page />, main);
}
