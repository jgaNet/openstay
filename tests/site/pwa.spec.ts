import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

/**
 * The installable site (ADR 129) held without a browser: its manifest and its icons, the pages that point at them, and the service
 * worker's jobs, showing what a push carries and opening the page a tap names, on this site only, and keeping the site's own
 * pages and files for offline (ADR 131). The browser suites (messages.browser.mjs, offline.browser.mjs, `yarn test:site`) hold
 * the registration and the pages.
 */

const ROOT = process.cwd();
const SITE = join(ROOT, 'site');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

type Listener = (event: Record<string, unknown>) => void;
interface Shown {
  title: string;
  options: { body: string; tag?: string; icon: string; data: { url: string } };
}

/** The service worker run against a fake `self` at `scope`: what it listens to, what it shows and which windows it opens. */
function worker(
  scope = 'https://openstay.example.test/',
  windows: { url: string }[] = [],
  globals: Record<string, unknown> = {},
) {
  const listeners: Record<string, Listener> = {};
  const shown: Shown[] = [];
  const opened: string[] = [];
  const navigated: string[] = [];
  const focused: string[] = [];
  const self = {
    registration: {
      scope,
      showNotification: async (title: string, options: Shown['options']) => void shown.push({ title, options }),
    },
    clients: {
      claim: async () => undefined,
      matchAll: async () =>
        windows.map(w => ({
          url: w.url,
          navigate: async (url: string) => void navigated.push(url),
          focus: async () => void focused.push(w.url),
        })),
      openWindow: async (url: string) => void opened.push(url),
    },
    skipWaiting: () => undefined,
    addEventListener: (name: string, listener: Listener) => {
      listeners[name] = listener;
    },
  };
  runInNewContext(read('site/sw.js'), { self, URL, ...globals });
  const fire = async (name: string, event: Record<string, unknown>) => {
    let waited: Promise<unknown> = Promise.resolve();
    listeners[name]({ ...event, waitUntil: (p: Promise<unknown>) => (waited = p) });
    await waited;
  };
  return { listeners, shown, opened, navigated, focused, fire };
}

describe('the installable site', () => {
  const manifest = JSON.parse(read('site/manifest.webmanifest')) as {
    display: string;
    start_url: string;
    scope: string;
    icons: { src: string; sizes: string }[];
    shortcuts: { url: string }[];
  };

  it('has a manifest that opens the site on its own, with icons that exist', () => {
    expect(manifest.display).toBe('standalone');
    expect(new URL(manifest.start_url, 'https://x.test/').pathname).toBe('/');
    expect(manifest.scope).toBe('./');
    expect(manifest.icons.map(i => i.sizes)).toEqual(expect.arrayContaining(['256x256', '512x512']));
    for (const icon of manifest.icons) expect(existsSync(join(SITE, icon.src))).toBe(true);
    for (const shortcut of manifest.shortcuts) expect(existsSync(join(SITE, shortcut.url, 'index.html'))).toBe(true);
  });

  it('is pointed at by every page of the site, with a path that reaches it', () => {
    const pages = [
      ...readdirSync(SITE).filter(f => f.endsWith('.html') && f !== '404.html'),
      ...readdirSync(SITE, { withFileTypes: true })
        .filter(d => d.isDirectory() && existsSync(join(SITE, d.name, 'index.html')))
        .map(d => `${d.name}/index.html`),
      ...readdirSync(join(SITE, 'en'), { withFileTypes: true })
        .filter(d => d.isDirectory() && existsSync(join(SITE, 'en', d.name, 'index.html')))
        .map(d => `en/${d.name}/index.html`),
      'en/index.html',
    ];
    for (const page of pages) {
      const href = /<link rel="manifest" href="([^"]+)"/.exec(read(`site/${page}`))?.[1];
      expect([page, href && resolve(dirname(join(SITE, page)), href)]).toEqual([
        page,
        join(SITE, 'manifest.webmanifest'),
      ]);
    }
  });

  it('shows what a push carries, under its tag, opening the page it names', async () => {
    const sw = worker();
    await sw.fire('push', {
      data: {
        json: () => ({
          title: 'Nouveau message',
          body: 'Vous avez reçu un nouveau message sur Port Ouvert.',
          url: 'https://openstay.example.test/messages/#c1',
          tag: 'conversation-c1',
        }),
      },
    });
    expect(sw.shown).toEqual([
      {
        title: 'Nouveau message',
        options: expect.objectContaining({
          body: 'Vous avez reçu un nouveau message sur Port Ouvert.',
          tag: 'conversation-c1',
          icon: 'https://openstay.example.test/brand/openstay-icon-256.png',
          data: { url: 'https://openstay.example.test/messages/#c1' },
        }),
      },
    ]);
  });

  it('never opens another site, and shows a push it cannot read as Port Ouvert', async () => {
    const sw = worker();
    await sw.fire('push', { data: { json: () => ({ title: 'Hi', url: 'https://evil.example/' }) } });
    await sw.fire('push', {
      data: {
        json: () => {
          throw new Error('not JSON');
        },
      },
    });
    expect(sw.shown.map(s => [s.title, s.options.data.url])).toEqual([
      ['Hi', 'https://openstay.example.test/'],
      ['Port Ouvert', 'https://openstay.example.test/'],
    ]);
  });

  it('opens the page a tap names, in a window of the site already open when there is one', async () => {
    const url = 'https://openstay.example.test/en/messages/#c2';
    let closed = 0;
    const notification = { close: () => void closed++, data: { url } };

    const none = worker();
    await none.fire('notificationclick', { notification });
    expect(none.opened).toEqual([url]);
    expect(closed).toBe(1);

    const open = worker('https://openstay.example.test/', [{ url: 'https://openstay.example.test/account/' }]);
    await open.fire('notificationclick', { notification });
    expect(open.opened).toEqual([]);
    expect(open.navigated).toEqual([url]);
    expect(open.focused).toEqual(['https://openstay.example.test/account/']);
  });
});

/** A network that answers the paths it is given (a page's text), and fails every other one as a browser offline does. */
function network(pages: Record<string, string>, { never = false } = {}) {
  const asked: string[] = [];
  const fetch = (request: string | { url: string }) => {
    const url = typeof request === 'string' ? request : request.url;
    asked.push(url);
    if (never) return new Promise<Response>(() => undefined);
    const path = new URL(url).pathname;
    if (path in pages) return Promise.resolve(new Response(pages[path], { status: 200 }));
    return Promise.reject(new TypeError('Failed to fetch'));
  };
  return { fetch, asked };
}

/** The browser's caches, kept in memory: a response kept under a URL, read back as a copy. */
function memoryCaches(fetch: (url: string) => Promise<Response>) {
  const stores = new Map<string, Map<string, Response>>();
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        add: async (url: string) => void store.set(url, await fetch(url)),
        put: async (key: string, response: Response) => void store.set(key, response),
        match: async (key: string) => store.get(key)?.clone(),
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  return { caches, stores };
}

describe('the installable site offline', () => {
  const SCOPE = 'https://openstay.example.test/';
  // The three seconds the network is given pass at once with `late`, never without it.
  const offlineWorker = (pages: Record<string, string>, options: { never?: boolean; late?: boolean } = {}) => {
    const net = network(pages, options);
    const memory = memoryCaches(net.fetch);
    const sw = worker(SCOPE, [], {
      caches: memory.caches,
      fetch: net.fetch,
      Response,
      setTimeout: (run: () => void) => (options.late ? run() : undefined),
    });
    /** A request the worker is given: what it answers, or undefined when it leaves it to the browser. */
    const ask = async (url: string, { method = 'GET', mode = 'navigate' } = {}) => {
      let answered: Promise<Response> | undefined;
      sw.listeners.fetch({ request: { url, method, mode }, respondWith: (p: Promise<Response>) => (answered = p) });
      return answered && (await answered);
    };
    return { sw, net, memory, ask };
  };

  it('keeps the offline page and my bookings when installed, and drops an older cache when activated', async () => {
    const { sw, memory } = offlineWorker({ '/offline/': 'hors ligne', '/en/offline/': 'offline', '/bookings/': 'mes' });
    memory.stores.set('openstay-site-v0', new Map());
    await sw.fire('install', {});
    await sw.fire('activate', {});
    expect([...memory.stores.keys()]).toEqual(['openstay-site-v1']);
    const kept = [...memory.stores.get('openstay-site-v1')!.keys()];
    expect(kept).toEqual([`${SCOPE}offline/`, `${SCOPE}en/offline/`, `${SCOPE}bookings/`]);
    for (const path of ['offline/index.html', 'en/offline/index.html', 'bookings/index.html', 'en/bookings/index.html'])
      expect(existsSync(join(SITE, path))).toBe(true);
  });

  it('reads a page from the network first and keeps it; without a network, shows the copy, whatever its query', async () => {
    const pages: Record<string, string> = { '/bookings/': 'version 1' };
    const { ask } = offlineWorker(pages);
    expect(await (await ask(`${SCOPE}bookings/?api=x`))!.text()).toBe('version 1');
    pages['/bookings/'] = 'version 2';
    expect(await (await ask(`${SCOPE}bookings/`))!.text()).toBe('version 2');
    delete pages['/bookings/'];
    expect(await (await ask(`${SCOPE}bookings/?api=y`))!.text()).toBe('version 2');
  });

  it('shows the copy when the network takes too long', async () => {
    const slow = offlineWorker({}, { never: true, late: true });
    const cache = await slow.memory.caches.open('openstay-site-v1');
    await cache.put(`${SCOPE}bookings/`, new Response('kept'));
    expect(await (await slow.ask(`${SCOPE}bookings/`))!.text()).toBe('kept');
  });

  it("answers the offline page, in the page's language, at a page never read here, and fails a file never read", async () => {
    const { sw, ask } = offlineWorker({
      '/offline/': '<html><head></head>Hors ligne',
      '/en/offline/': '<html><head></head>Offline',
    });
    await sw.fire('install', {});
    const fr = await ask(`${SCOPE}listing/?id=1`);
    expect(fr!.status).toBe(503);
    expect(await fr!.text()).toBe(`<html><head>\n    <base href="${SCOPE}offline/" /></head>Hors ligne`);
    const en = await ask(`${SCOPE}en/messages/`);
    expect(await en!.text()).toBe(`<html><head>\n    <base href="${SCOPE}en/offline/" /></head>Offline`);
    expect((await ask(`${SCOPE}listing.js`, { mode: 'no-cors' }))!.type).toBe('error');
    expect((await offlineWorker({}).ask(`${SCOPE}listing/`))!.type).toBe('error');
  });

  it('leaves another origin (the API, the fonts) and anything but a read to the browser', async () => {
    const { ask, net } = offlineWorker({});
    expect(await ask('https://api.openstay.example.test/v1/bookings/mine', { mode: 'cors' })).toBeUndefined();
    expect(await ask(`${SCOPE}bookings/`, { method: 'POST' })).toBeUndefined();
    expect(net.asked).toEqual([]);
  });
});
