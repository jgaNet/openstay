// « Balade » (ADR 245), in a real browser (Chromium, through Playwright): music from Spotify's embedded player or FIP; once the
// walk starts, the place within 50 metres is told by the device's voice while the music pauses, then the next place is pointed to,
// and the music comes back; walking on to it tells it in turn. An account the walk mode is not open to is told so. Both languages,
// a phone, axe's WCAG 2.2 AA rules. The site is served from web/dist by a static server here; the API, Spotify's script, the
// position and the voice are stood in for: nothing outside is reached.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.SCREENSHOTS || '';
const API = 'https://api.akoste.exostic.com/v1';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }; // prettier-ignore

let server;
let origin;
let browser;

before(async () => {
  server = createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(join(SITE, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end(await readFile(join(SITE, '404.html')));
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise(r => server?.close(r));
});

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
// Nîmes: the arena, the Maison Carrée about 500 m north-west of it; the walker starts at the arena's door.
const DOOR = { latitude: 43.8351, longitude: 4.3596 };
const MAISON_DOOR = { latitude: 43.8383, longitude: 4.3562 };
const PLACES = [
  { id: 'arenes', title: 'Les Arènes', kind: 'culture', summary: 'Un amphithéâtre romain.', place: { name: 'Nîmes', lat: 43.8348, lng: 4.3597 }, imageUrl: null, url: null }, // prettier-ignore
  { id: 'maison', title: 'La Maison Carrée', kind: 'culture', summary: 'Un temple romain.', place: { name: 'Nîmes', lat: 43.8384, lng: 4.3561 }, imageUrl: null, url: null }, // prettier-ignore
];

/** Spotify's script, stood in for: its controller counts what the page asks of it on window.__spotify. */
// Spotify's loader, as the real one is: it only adds a second script, from Spotify's CDN, which drives the player; the page's
// policy must allow both, or the player never comes.
const FAKE_SPOTIFY_LOADER = `(() => {
  const a = document.createElement('script');
  a.src = 'https://embed-cdn.spotifycdn.com/_next/static/iframe_api.fake.js';
  document.head.appendChild(a);
})();`;
const FAKE_SPOTIFY = `(() => {
  window.__spotify = [];
  const api = { createController(element, options, ready) {
    window.__spotify.push('create:' + options.uri);
    element.appendChild(document.createElement('iframe')).title = 'Spotify';
    const listeners = [];
    const say = isPaused => listeners.forEach(l => l({ data: { isPaused } }));
    ready({
      loadUri: uri => window.__spotify.push('load:' + uri),
      play: () => (window.__spotify.push('play'), say(false)),
      pause: () => (window.__spotify.push('pause'), say(true)),
      resume: () => (window.__spotify.push('resume'), say(false)),
      addListener: (event, listener) => listeners.push(listener),
    });
  } };
  setTimeout(() => window.onSpotifyIframeApiReady && window.onSpotifyIframeApiReady(api), 0);
})();`;

async function axe(page) {
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  });
}

async function open(path, { open: walkOpen = true } = {}) {
  const context = await browser.newContext({ ...PHONE, permissions: ['geolocation'], geolocation: DOOR });
  const asked = [];
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const url = route.request().url();
    if (url.startsWith(API)) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const path = url.slice(API.length);
      asked.push(path);
      const json = (status, data) =>
        route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) }); // prettier-ignore
      if (path.startsWith('/walks/places'))
        return walkOpen
          ? json(200, { places: PLACES, source: { name: 'DATAtourisme', licence: 'Licence Ouverte 2.0', url: 'https://www.datatourisme.fr' } }) // prettier-ignore
          : json(403, { error: 'WalkModeNotOpen', message: 'reserved' });
      if (path.startsWith('/trips/mine')) return json(200, []);
      if (path.startsWith('/accounts/me'))
        return json(200, { id: 'me', email: 'ana@example.com', roles: ['traveller'] });
      return json(200, []);
    }
    if (url.startsWith('https://open.spotify.com/embed/iframe-api/'))
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_SPOTIFY_LOADER });
    if (url.startsWith('https://embed-cdn.spotifycdn.com/'))
      // Evaluated from a string, as Spotify's own is built.
      return route.fulfill({
        status: 200,
        contentType: 'text/javascript',
        body: `eval(${JSON.stringify(FAKE_SPOTIFY)});`,
      });
    return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
  });
  await context.addInitScript(() => {
    localStorage.setItem('akoste.token', 'a-token');
    // The device's voice, stood in for: what it says is kept, and each saying ends a moment later.
    window.__said = [];
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        speak(u) {
          if (u.text) window.__said.push(u.text);
          setTimeout(() => u.onend && u.onend(), 30);
        },
        cancel() {},
      },
    });
    Object.defineProperty(navigator, 'wakeLock', {
      value: { request: async () => ((window.__awake = true), { release: async () => (window.__awake = false) }) },
    });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  await page.waitForSelector('#walk [data-action="walk-start"]');
  return { page, context, errors, asked };
}

for (const { root, lang, t } of [
  {
    root: '/walk/',
    lang: 'fr',
    t: {
      h1: 'Balade',
      next: /^À \d+0 mètres au nord-ouest, La Maison Carrée\.$/,
      notOpen: 'réservé',
      nothing: 'Plus rien',
    },
  },
  {
    root: '/en/walk/',
    lang: 'en',
    t: {
      h1: 'Walk',
      next: /^\d+0 metres to the north-west, La Maison Carrée\.$/,
      notOpen: 'reserved',
      nothing: 'Nothing else',
    },
  },
]) {
  test(`${root}: a place within 50 metres is told while the music pauses, then the next is pointed to`, async () => {
    const { page, context, errors, asked } = await open(root);
    try {
      assert.equal(await page.getAttribute('html', 'lang'), lang);
      assert.equal((await page.textContent('#walk h1')).trim(), t.h1);
      // The radio first (the owner, 2 January 2027: « Met radio FIP en premier »), before Spotify in the switch.
      assert.deepEqual(await page.$$eval('.walk-switch [data-music]', all => all.map(b => b.dataset.music)), [
        'radio',
        'spotify',
      ]);
      assert.equal(await page.getAttribute('[data-music="radio"]', 'aria-pressed'), 'true');
      assert.equal(await page.locator('audio.walk-radio').count(), 1);
      // Spotify chosen: its player embedded.
      await page.click('[data-music="spotify"]');
      await page.waitForFunction(() => (window.__spotify || []).some(x => x.startsWith('create:spotify:playlist:')));
      assert.equal(await page.getAttribute('[data-music="spotify"]', 'aria-pressed'), 'true');
      const wide = await page.evaluate(() =>
        [...document.querySelectorAll('body *')]
          .filter(
            e =>
              e.getBoundingClientRect().right > 376 &&
              ![...e.children].some(c => c.getBoundingClientRect().right > 376),
          )
          .map(e => `${e.tagName}.${e.className}:${Math.round(e.getBoundingClientRect().right)}`)
          .slice(0, 5),
      );
      assert.deepEqual(wide, [], 'nothing wider than the phone');
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-start.png` });
      await page.click('[data-action="walk-start"]');
      // At the arena's door: the arena is told, then the Maison Carrée pointed to, the music paused in between.
      await page.waitForFunction(() => window.__said.length >= 2);
      const said = await page.evaluate(() => window.__said);
      assert.equal(said[0], 'Les Arènes. Un amphithéâtre romain.');
      assert.match(said[1], t.next);
      await page.waitForFunction(() => window.__spotify.includes('resume'));
      const spotify = await page.evaluate(() => window.__spotify.filter(x => !x.startsWith('create')));
      assert.deepEqual(spotify.slice(0, 3), ['play', 'pause', 'resume']);
      assert.ok(await page.evaluate(() => window.__awake));
      assert.ok(
        asked.some(p => p.startsWith('/walks/places?lat=43.835')),
        asked.join(' '),
      );
      await page.waitForSelector('.walk-next[data-place="maison"] .walk-arrow');
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-next.png` });
      // The pocket mode: black over the page, the next place dim in it; a tap does nothing, a finger held unlocks it.
      await page.click('[data-action="walk-pocket"]');
      await page.waitForSelector('.walk-pocket .walk-pocket-line[data-place="maison"]');
      assert.equal(
        await page.evaluate(() => getComputedStyle(document.querySelector('.walk-pocket')).backgroundColor),
        'rgb(0, 0, 0)',
      );
      const box = await page.locator('.walk-pocket').boundingBox();
      assert.deepEqual([box.x, box.y, box.width, box.height], [0, 0, 375, 812]);
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.action), 'walk-unpocket');
      assert.deepEqual(await axe(page), []);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-pocket.png` });
      await page.tap('.walk-pocket-exit');
      await page.tap('.walk-pocket', { position: { x: 40, y: 40 } });
      await page.waitForTimeout(300);
      assert.equal(await page.locator('.walk-pocket').count(), 1, 'a tap does not unlock');
      const exit = await page.locator('.walk-pocket-exit').boundingBox();
      await page.mouse.move(exit.x + exit.width / 2, exit.y + exit.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(1000);
      await page.mouse.up();
      await page.waitForSelector('.walk-pocket', { state: 'detached' });
      // Walking on to it tells it, and nothing is left to point to.
      await context.setGeolocation(MAISON_DOOR);
      await page.waitForFunction(() => window.__said.length >= 3);
      assert.equal((await page.evaluate(() => window.__said))[2], 'La Maison Carrée. Un temple romain.');
      await page.waitForFunction(text => document.querySelector('.walk-now').textContent.includes(text), t.nothing);
      // Stopped: the music pauses and the screen may sleep.
      await page.click('[data-action="walk-stop"]');
      await page.waitForFunction(() => window.__awake === false);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${root}: the radio, chosen at first, and an account the walk mode is not open to`, async () => {
    const { page, context, errors } = await open(root, { open: false });
    try {
      assert.equal(await page.getAttribute('[data-music="radio"]', 'aria-pressed'), 'true');
      assert.equal(await page.getAttribute('audio.walk-radio', 'src'), 'https://icecast.radiofrance.fr/fip-hifi.aac');
      await page.click('[data-action="walk-start"]');
      await page.waitForFunction(text => document.querySelector('#alert')?.textContent.includes(text), t.notOpen);
      assert.equal(await page.locator('[data-action="walk-start"]').count(), 1);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
