// OpenStay's service worker (ADR 128). It caches nothing: the site is read from the network, as without it. It shows the notices
// OpenStay pushes, and a tap opens the page the push names, in a window of the site that is already open when there is one.
// A push carries only what the email would: what happened and where to look, never a message's text.
'use strict';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

const ICON = new URL('brand/openstay-icon-256.png', self.registration.scope).href;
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
  const title = typeof notice.title === 'string' && notice.title ? notice.title : 'OpenStay';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof notice.body === 'string' ? notice.body : '',
      icon: ICON,
      badge: ICON,
      tag: typeof notice.tag === 'string' ? notice.tag : undefined,
      renotify: typeof notice.tag === 'string',
      data: { url: pageOf(notice.url || SITE.href) },
    }),
  );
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
