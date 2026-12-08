import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

/**
 * The installable site (ADR 129) held without a browser: its manifest and its icons, the pages that point at them, and the service
 * worker's two jobs, showing what a push carries and opening the page a tap names, on this site only. The browser suite
 * (messages.browser.mjs, `yarn test:site`) holds the registration and the pages.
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
function worker(scope = 'https://openstay.example.test/', windows: { url: string }[] = []) {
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
  runInNewContext(read('site/sw.js'), { self, URL });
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
          body: 'Vous avez reçu un nouveau message sur OpenStay.',
          url: 'https://openstay.example.test/messages/#c1',
          tag: 'conversation-c1',
        }),
      },
    });
    expect(sw.shown).toEqual([
      {
        title: 'Nouveau message',
        options: expect.objectContaining({
          body: 'Vous avez reçu un nouveau message sur OpenStay.',
          tag: 'conversation-c1',
          icon: 'https://openstay.example.test/brand/openstay-icon-256.png',
          data: { url: 'https://openstay.example.test/messages/#c1' },
        }),
      },
    ]);
  });

  it('never opens another site, and shows a push it cannot read as OpenStay', async () => {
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
      ['OpenStay', 'https://openstay.example.test/'],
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
