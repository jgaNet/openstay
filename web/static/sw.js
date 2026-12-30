// Akoste's service worker (ADR 129, ADR 131). It shows the notices Akoste pushes, and a tap opens the page the push names, in
// a window of the site that is already open when there is one. A push carries only what the email would: what happened and
// where to look, never a message's text.
// Offline (ADR 131): the site's own pages and files are read from the network first, as before, and the last copy of each is
// kept; when the network does not answer, or takes more than three seconds, the copy is shown, and a page never read on this
// device opens the offline page, which says so. Only the site's files are kept: the API is another origin and is never read
// here; what a page shows offline from the API, it keeps itself (api.js).
'use strict';

const CACHE = 'akoste-site-v1';
// Kept as soon as the app is installed: the offline page, and my bookings with what they need.
const SHELL = [
  'offline/',
  'en/offline/',
  'bookings/',
  'en/bookings/',
  'home.css',
  'account.css',
  'api.js',
  'bookings.js',
  'favicon.svg',
  'manifest.webmanifest',
  'brand/akoste-icon-256.png',
  'fonts/fonts.css',
  'fonts/Fraunces-normal-latin.woff2',
  'fonts/Fraunces-italic-latin.woff2',
  'fonts/Inter-normal-latin.woff2',
  'fonts/BarlowCondensed-normal-latin.woff2',
];
const PATIENCE_MS = 3000;

self.addEventListener('install', event => {
  self.skipWaiting();
  // One file missing does not keep the others, nor the worker, from being installed.
  event.waitUntil(
    caches
      .open(CACHE)
      .then(cache => Promise.all(SHELL.map(path => cache.add(new URL(path, SITE).href).catch(() => null)))),
  );
});
self.addEventListener('activate', event =>
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(k => (k.startsWith('akoste-site-') && k !== CACHE) || k.startsWith('openstay-site-'))
            .map(k => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);

const ICON = new URL('brand/akoste-icon-256.png', self.registration.scope).href;
const SITE = new URL(self.registration.scope);

/** The page a push may open: one of this site's, never another's. */
function pageOf(url) {
  try {
    const page = new URL(url, SITE);
    return page.origin === SITE.origin ? page.href : SITE.href;
  } catch {
    return SITE.href;
  }
}

self.addEventListener('push', event => {
  let notice = {};
  try {
    notice = event.data ? event.data.json() : {};
  } catch {
    notice = {};
  }
  const title = typeof notice.title === 'string' && notice.title ? notice.title : 'Akoste';
  event.waitUntil(
    Promise.all([
      bump(),
      // The open pages hear of it too: one waiting for what the push says (a guide's voice, ADR 241) asks for it at once.
      self.clients
        .matchAll({ type: 'window' })
        .then(pages => pages.forEach(page => page.postMessage({ type: 'akoste-push', tag: notice.tag ?? null }))),
      self.registration.showNotification(title, {
        body: typeof notice.body === 'string' ? notice.body : '',
        icon: ICON,
        badge: ICON,
        tag: typeof notice.tag === 'string' ? notice.tag : undefined,
        renotify: typeof notice.tag === 'string',
        data: { url: pageOf(notice.url || SITE.href) },
      }),
    ]),
  );
});

// ---- the app's badge ------------------------------------------------------------------------------------------------------
// The installed app's icon carries how many notifications and messages are new. A page that reads them sets the number
// (api.js posts it here); a push received while no page is open adds one, until a page reads the true number again. The
// number is kept in the cache, since the worker may be stopped between two pushes.
const BADGE = new URL('__badge__', SITE).href;

async function badgeCount() {
  const kept = await (await caches.open(CACHE)).match(BADGE);
  const n = kept ? Number(await kept.text()) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Keeps the number; with `show`, also puts it on the app's icon (a page that sends the number has already put it there). */
async function keepBadge(n, show) {
  await (await caches.open(CACHE)).put(BADGE, new Response(String(n)));
  const nav = self.navigator;
  if (!show || !nav || !('setAppBadge' in nav)) return;
  await (n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge()).catch(() => null);
}

const bump = () =>
  badgeCount()
    .then(n => keepBadge(n + 1, true))
    .catch(() => null);

self.addEventListener('message', event => {
  const n = event.data && event.data.badge;
  if (Number.isInteger(n) && n >= 0) event.waitUntil(keepBadge(n, false).catch(() => null));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = pageOf(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const same =
        windows.find(client => client.url === url) ||
        windows.find(client => new URL(client.url).origin === SITE.origin);
      if (same) {
        if (same.url !== url && 'navigate' in same) await same.navigate(url).catch(() => null);
        return same.focus();
      }
      return self.clients.openWindow(url);
    })(),
  );
});

// ---- offline ------------------------------------------------------------------------------------------------------------
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Another origin (the API, the fonts, a payment page) is the browser's business, as without this worker.
  if (url.origin !== SITE.origin || !url.pathname.startsWith(SITE.pathname)) return;
  event.respondWith(answer(request, url));
});

/** A page is kept under its path: what it shows comes from its query and its fragment, read by its script. */
const keyOf = url => url.origin + url.pathname;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function answer(request, url) {
  const cache = await caches.open(CACHE);
  const network = fetch(request).then(response => {
    if (response.ok && !response.redirected) cache.put(keyOf(url), response.clone()).catch(() => null);
    return response;
  });
  const kept = await cache.match(keyOf(url));
  if (!kept) return network.catch(() => offline(request, url, cache));
  // A copy is kept: the network has three seconds, then the copy is shown (and the network still renews it).
  return Promise.race([network.catch(() => kept), wait(PATIENCE_MS).then(() => kept)]);
}

/**
 * A page never read on this device, without a network: the offline page, in the page's language, answered at the page's own
 * address (a reload tries the page again), its links read from where the offline page lives.
 */
async function offline(request, url, cache) {
  if (request.mode !== 'navigate') return Response.error();
  const english = url.pathname.startsWith(SITE.pathname + 'en/');
  const page = new URL(english ? 'en/offline/' : 'offline/', SITE).href;
  const kept = await cache.match(page);
  if (!kept) return Response.error();
  const html = (await kept.text()).replace('<head>', `<head>\n    <base href="${page}" />`);
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } });
}
