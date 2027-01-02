// « Balade » (ADR 245), in a real browser (Chromium, through Playwright): music from Spotify's embedded player or FIP; once the
// walk starts, the place within 25 metres is told by the device's voice while the music pauses, then the next place is pointed to,
// and the music comes back; walking on to it tells it in turn. An account the walk mode is not open to is told so. Both languages,
// a phone, axe's WCAG 2.2 AA rules. The site is served from web/dist by a static server here; the API, Spotify's script, the
// position and the voice are stood in for: nothing outside is reached.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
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
    // As GitHub Pages does: an address without an extension is the document of that name (/spotify/callback).
    else if (!extname(path)) path += '.html';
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
  { id: 'arenes', title: 'Les Arènes', kind: 'culture', summary: 'Un amphithéâtre romain.', place: { name: 'Nîmes', lat: 43.8350, lng: 4.3597 }, imageUrl: null, url: null }, // prettier-ignore
  { id: 'maison', title: 'La Maison Carrée', kind: 'culture', summary: 'Un temple romain.', place: { name: 'Nîmes', lat: 43.8384, lng: 4.3561 }, imageUrl: null, url: null }, // prettier-ignore
];
// A third place, some 600 m west of the Maison Carrée: two places ahead once the arena is told.
const TEMPLE = { id: 'temple', title: 'Le temple de Diane', kind: 'culture', summary: 'Un sanctuaire.', place: { name: 'Nîmes', lat: 43.8405, lng: 4.3495 }, imageUrl: null, url: null }; // prettier-ignore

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

// A trip under way (the device's today inside it) with a visit that has a guide, at the arena's door.
const ymd = d =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TRIP = { id: 'T1', name: 'Nîmes', from: ymd(new Date(Date.now() - 86400000)), to: ymd(new Date(Date.now() + 86400000)) }; // prettier-ignore
const VISIT = {
  id: 'V1',
  title: 'Les Arènes de Nîmes',
  place: { name: 'Les Arènes', lat: DOOR.latitude, lng: DOOR.longitude },
  guide: { guideId: 'G1', language: 'fr', title: 'Les Arènes en 3 étapes', steps: 3, minutes: 20, version: 1 },
};
const GUIDE = {
  id: 'G1',
  version: 1,
  title: 'Les Arènes en 3 étapes',
  introduction: 'Bienvenue aux Arènes.',
  minutes: 20,
  steps: ['La façade', 'Les gradins', 'La piste'].map((title, n) => ({
    id: `S${n + 1}`,
    title,
    history: `${title}, son histoire.`,
    whatToSee: [],
    whatToKnow: [],
    narration: null,
    sourceIds: [],
  })),
  sources: [],
};

// The walker's own Spotify app (ADR 246), stood in for: Spotify's sign-in sends the walker straight back with a code, its token
// exchange answers tokens, and its player answers what plays on the phone and counts what the page asks of it.
const SPOTIFY_CLIENT = 'akoste-test-client';
function spotifyStandIn(spotify) {
  return async route => {
    const request = route.request();
    const url = new URL(request.url());
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': '*',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (url.href.startsWith('https://accounts.spotify.com/authorize')) {
      spotify.authorize = Object.fromEntries(url.searchParams);
      const back = `${url.searchParams.get('redirect_uri')}?code=THE-CODE&state=${url.searchParams.get('state')}`;
      return route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` }); // prettier-ignore
    }
    if (url.href === 'https://accounts.spotify.com/api/token') {
      spotify.token = Object.fromEntries(new URLSearchParams(request.postData() ?? ''));
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }) }); // prettier-ignore
    }
    if (url.href.startsWith('https://api.spotify.com/v1/me/player')) {
      const path = url.pathname.replace('/v1', '') + url.search;
      spotify.calls.push(`${request.method()} ${path}`);
      if (spotify.premium === false)
        return route.fulfill({ status: 403, contentType: 'application/json', headers: cors, body: JSON.stringify({ error: { status: 403, reason: 'PREMIUM_REQUIRED' } }) }); // prettier-ignore
      if (request.method() === 'PUT') return route.fulfill({ status: 204, headers: cors });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ is_playing: true, device: { name: 'Pixel 8', volume_percent: 70 }, item: { name: 'Teardrop', artists: [{ name: 'Massive Attack' }] } }) }); // prettier-ignore
    }
    return null;
  };
}

// MapLibre, stood in for (ADR 247): it records what the walk asks of it — the style, the way's line, the markers, the moves.
const FAKE_MAPLIBRE = `(() => {
  window.__map = [];
  class Map {
    constructor(options) {
      this.handlers = {};
      this.sources = {};
      this.container = options.container;
      window.__map.push(['map', options.style]);
      setTimeout(() => (this.handlers.load || []).forEach(f => f()), 0);
    }
    on(event, f) { (this.handlers[event] ||= []).push(f); return this; }
    addSource(id, source) {
      const points = data => (data.geometry ? data.geometry.coordinates.length : 0);
      this.sources[id] = { setData: data => window.__map.push(['setData', points(data)]) };
      window.__map.push(['source', id, points(source.data)]);
    }
    addLayer(layer) { window.__map.push(['layer', layer.id]); }
    getSource(id) { return this.sources[id]; }
    resize() { window.__map.push(['resize']); }
    fitBounds() { window.__map.push(['fit']); }
    easeTo() { window.__map.push(['ease']); }
    remove() { window.__map.push(['remove']); }
  }
  class Marker {
    constructor(options) { this.el = options && options.element; this.name = this.el ? this.el.className : 'place'; }
    setLngLat() { return this; }
    addTo(map) {
      if (this.el) {
        // Side by side, as places apart are on a real map.
        Object.assign(this.el.style, { position: 'absolute', top: '10px', left: 10 + 40 * map.container.children.length + 'px' });
        map.container.appendChild(this.el);
      }
      window.__map.push(['marker', this.name]);
      return this;
    }
    remove() { if (this.el) this.el.remove(); window.__map.push(['unmarker', this.name]); return this; }
  }
  window.maplibregl = { Map, Marker };
})();`;
// The way to the Maison Carrée from the arena's door, as OpenStreetMap's routing service on foot answered it.
const WAY = readFileSync(new URL('./walk-route.json', import.meta.url), 'utf8');

async function open(path, { open: walkOpen = true, trip = false, spotify = null, way = true, places = PLACES } = {}) {
  const context = await browser.newContext({ ...PHONE, permissions: ['geolocation'], geolocation: DOOR });
  const asked = [];
  const routed = [];
  // Akoste with an application at Spotify, named by the page, when the test drives the walker's Spotify app; none otherwise, and
  // the walk embeds Spotify's player.
  await context.route(/127\.0\.0\.1:\d+\/(en\/)?walk\/(\?.*)?$/, async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/name="akoste-spotify-client" content="[^"]*"/, `name="akoste-spotify-client" content="${spotify ? SPOTIFY_CLIENT : ''}"`); // prettier-ignore
    return route.fulfill({ response, body });
  });
  const standIn = spotify ? spotifyStandIn(spotify) : null;
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const url = route.request().url();
    if (standIn && /^https:\/\/(accounts|api)\.spotify\.com\//.test(url)) return standIn(route);
    if (url.startsWith(API)) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const path = url.slice(API.length);
      asked.push(path);
      const json = (status, data) =>
        route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) }); // prettier-ignore
      if (path.startsWith('/walks/places'))
        return walkOpen
          ? json(200, { places, source: { name: 'DATAtourisme', licence: 'Licence Ouverte 2.0', url: 'https://www.datatourisme.fr' } }) // prettier-ignore
          : json(403, { error: 'WalkModeNotOpen', message: 'reserved' });
      if (path.startsWith('/trips/mine')) return json(200, trip ? [TRIP] : []);
      if (trip && path.startsWith('/trips/T1/visits/V1/guide')) return json(200, GUIDE);
      if (trip && path.startsWith('/trips/T1')) return json(200, { ...TRIP, stages: [], visits: [VISIT] });
      if (path.startsWith('/accounts/me'))
        return json(200, { id: 'me', email: 'ana@example.com', roles: ['traveller'] });
      return json(200, []);
    }
    if (url.startsWith('https://routing.openstreetmap.de/routed-foot/')) {
      routed.push(url);
      return way
        ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: WAY }) // prettier-ignore
        : route.fulfill({ status: 429, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: 'Too many' }); // prettier-ignore
    }
    if (url.startsWith('https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/'))
      return url.endsWith('.js')
        ? route.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_MAPLIBRE })
        : route.fulfill({ status: 200, contentType: 'text/css', body: '' });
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
    window.__vibrated = [];
    navigator.vibrate = pattern => (window.__vibrated.push(pattern), true);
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
        getVoices: () => [],
        addEventListener() {},
        removeEventListener() {},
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
  return { page, context, errors, asked, routed };
}

for (const { root, lang, t } of [
  {
    root: '/walk/',
    lang: 'fr',
    t: {
      h1: 'Balade',
      walkingNow: 'Balade en cours',
      cancel: 'Annuler',
      counted: '2 lieux autour de vous · 1 lieu entendu',
      notOpen: 'réservé',
      nothing: 'Plus rien',
      offer: 'Écouter tout le guide',
      pocketGuide: 'Maintenir pour écouter le guide',
      playing: 'En cours sur Pixel 8',
      turn: 'Dans 40 mTournez à droite sur Rue des Arènes',
      turnSaid: 'Dans 40 m, tournez à droite sur Rue des Arènes',
      waySum: '510 m à pied · 7 min',
      wayFailed: 'L’itinéraire n’a pas pu être calculé',
      premium: 'Premium',
      ready: /^Le guide complet de Les Arènes de Nîmes vous attend/,
    },
  },
  {
    root: '/en/walk/',
    lang: 'en',
    t: {
      h1: 'Walk',
      walkingNow: 'Walking',
      cancel: 'Cancel',
      counted: '2 places around you · 1 place heard',
      notOpen: 'reserved',
      nothing: 'Nothing else',
      offer: 'Listen to the whole guide',
      pocketGuide: 'Hold to listen to the guide',
      playing: 'Playing on Pixel 8',
      turn: 'In 40 mTurn right onto Rue des Arènes',
      turnSaid: 'In 40 m, turn right onto Rue des Arènes',
      waySum: '510 m on foot · 7 min',
      wayFailed: 'The way could not be found',
      premium: 'Premium',
      ready: /^The whole guide of Les Arènes de Nîmes is ready/,
    },
  },
]) {
  test(`${root}: a place within 25 metres is told while the music pauses, then the next is pointed to`, async () => {
    const { page, context, errors, asked, routed } = await open(root);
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
      // At the arena's door: the arena is told, the music paused meanwhile; no next place is pointed to (the owner, 2 January
      // 2027: « Le mode balade n'a pas besoin d'indiquer le prochain lieu »).
      await page.waitForFunction(() => window.__said.length >= 1);
      await page.waitForFunction(() => window.__spotify.includes('resume'));
      assert.deepEqual(await page.evaluate(() => window.__said), ['Les Arènes. Un amphithéâtre romain.']);
      // The arena, come near, made the phone vibrate once; the Maison Carrée, 460 m away, not yet.
      assert.deepEqual(await page.evaluate(() => window.__vibrated), [[200, 100, 200]]);
      const spotify = await page.evaluate(() => window.__spotify.filter(x => !x.startsWith('create')));
      assert.deepEqual(spotify.slice(0, 3), ['play', 'pause', 'resume']);
      assert.ok(await page.evaluate(() => window.__awake));
      assert.ok(
        asked.some(p => p.startsWith('/walks/places?lat=43.835')),
        asked.join(' '),
      );
      await page.waitForFunction(text => document.querySelector('.walk-now h2')?.textContent === text, t.walkingNow);
      assert.equal(await page.locator('.walk-next').count(), 0);
      // The count of places under « Balade en cours », and the walk's button in sight without scrolling, on a phone as short as
      // the owner's (the owner, 2 January 2027: « Je ne veux pas de scroll pour le bouton »).
      assert.ok((await page.textContent('.walk-count')).includes(t.counted), await page.textContent('.walk-count'));
      await page.setViewportSize({ width: 390, height: 750 });
      await page.evaluate(() => scrollTo(0, 0));
      const inSight = await page.evaluate(() => {
        const button = document.querySelector('[data-action="walk-stop"]').getBoundingClientRect();
        const covers = [...document.querySelectorAll('body *')].filter(e => {
          const style = getComputedStyle(e);
          const box = e.getBoundingClientRect();
          return style.position === 'fixed' && box.top > innerHeight / 2 && box.width > innerWidth / 2;
        });
        const floor = Math.min(innerHeight, ...covers.map(e => e.getBoundingClientRect().top));
        return { bottom: Math.round(button.bottom), floor: Math.round(floor) };
      });
      assert.ok(inSight.bottom <= inSight.floor, JSON.stringify(inSight));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-short.png` });
      // The record as far from the panel's top as from its sides (the owner: « La marge haute devrait être la même »).
      const margins = await page.evaluate(() => {
        const panel = document.querySelector('.walk-player').getBoundingClientRect();
        const art = document.querySelector('.walk-art').getBoundingClientRect();
        return [Math.round(art.top - panel.top), Math.round(art.left - panel.left)];
      });
      assert.equal(margins[0], margins[1], JSON.stringify(margins));
      await page.setViewportSize({ width: 375, height: 812 });
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-next.png` });
      // The way on foot, drawn on the page (ADR 247): asked of the routing service from the walker to the Maison Carrée, its
      // next turn said on the screen, the map in OpenFreeMap's « Bright » style with the way, the place and the walker.
      // The record is the player's artwork; turned over, the map of the places around, each a button, the one heard dim.
      assert.equal(await page.locator('.walk-art .guide-disc').count(), 1);
      assert.equal(await page.locator('.walk-route-map').count(), 0);
      await page.click('[data-action="walk-map"]');
      await page.waitForSelector('.walk-art .walk-route-map .walk-route-place[data-place="maison"]');
      assert.equal(await page.locator('.walk-art .guide-disc').count(), 0);
      assert.equal(await page.locator('.walk-route-place.heard[data-place="arenes"]').count(), 1);
      assert.deepEqual(await axe(page), []);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-around.png` });
      // A place touched: the way to it, and it is where the walk now leads.
      await page.click('.walk-route-place[data-place="maison"]');
      await page.waitForSelector('.walk-way[data-way="drawn"]');
      await page.waitForSelector('.walk-next[data-place="maison"] .walk-arrow');
      assert.equal(routed.length, 1);
      assert.match(
        routed[0],
        /\/foot\/4\.3596,43\.8351;4\.3561,43\.8384\?overview=full&geometries=geojson&steps=true$/,
      );
      assert.equal((await page.textContent('.walk-way-turn')).trim(), t.turn);
      assert.equal((await page.textContent('.walk-way-sum')).trim(), t.waySum);
      await page.waitForFunction(() => window.__map.some(([what]) => what === 'fit'));
      const drawn = await page.evaluate(() => window.__map);
      assert.deepEqual(drawn[0], ['map', 'https://tiles.openfreemap.org/styles/bright']);
      assert.ok(
        drawn.some(([what, id]) => what === 'source' && id === 'way'),
        JSON.stringify(drawn),
      );
      assert.ok(
        drawn.some(([what, points]) => what === 'setData' && points === 30),
        JSON.stringify(drawn),
      );
      assert.ok(drawn.some(([what, name]) => what === 'marker' && name === 'walk-route-me'));
      assert.ok(drawn.some(([what, name]) => what === 'marker' && name === 'place'));
      // Heading somewhere, its turns are said aloud at once (the owner, 2 January 2027: « Quand on est en route vers quelque chose
      // activer le son des directions »), and the choice kept.
      await page.waitForFunction(text => window.__said.includes(text), t.turnSaid);
      assert.equal(await page.evaluate(() => window.__said.filter(Boolean).at(-1)), t.turnSaid);
      assert.equal(await page.getAttribute('[data-action="walk-say-turns"]', 'aria-pressed'), 'true');
      assert.equal(await page.evaluate(() => localStorage.getItem('akoste.walk.sayTurns')), '1');
      // Said once: the same turn is not said again while the walker stays; the speaker pill silences them, and they come back.
      const once = await page.evaluate(() => window.__said.filter(Boolean).length);
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(() => window.__said.filter(Boolean).length), once);
      await page.click('[data-action="walk-say-turns"]');
      assert.equal(await page.getAttribute('[data-action="walk-say-turns"]', 'aria-pressed'), 'false');
      assert.equal(await page.evaluate(() => localStorage.getItem('akoste.walk.sayTurns')), '0');
      await page.click('[data-action="walk-say-turns"]');
      await page.waitForFunction(n => window.__said.filter(Boolean).length > n, once);
      // Google Maps, the fallback: on foot, in the phone's maps app.
      const google = new URL(await page.getAttribute('.walk-way [data-action="walk-google"]', 'href'));
      assert.equal(google.origin + google.pathname, 'https://www.google.com/maps/dir/');
      assert.equal(google.searchParams.get('travelmode'), 'walking');
      assert.equal(google.searchParams.get('destination'), '43.8384,4.3561');
      assert.equal((await page.textContent('[data-action="walk-way-close"]')).trim(), t.cancel);
      assert.deepEqual(await axe(page), []);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-way.png`, fullPage: true });
      // Put away: the way and where it led gone, nothing asked again; the record back when the map is turned over.
      await page.click('[data-action="walk-way-close"]');
      await page.waitForSelector('[data-action="walk-way-close"]', { state: 'detached' });
      assert.equal(await page.locator('.walk-way').count(), 0);
      assert.equal(await page.locator('.walk-next').count(), 0);
      await page.click('[data-action="walk-map"]');
      await page.waitForSelector('.walk-art .guide-disc');
      assert.equal(routed.length, 1);
      // The pocket mode: black over the page, the next place dim in it; a tap does nothing, a finger held unlocks it.
      await page.click('[data-action="walk-pocket"]');
      await page.waitForSelector('.walk-pocket');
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
      // The phone's bars are black in the pocket, and come back after it.
      assert.deepEqual(await page.$$eval('meta[name="theme-color"]', all => all.map(m => m.content)), [
        '#000000',
        '#000000',
      ]);
      const exit = await page.locator('.walk-pocket-exit').boundingBox();
      await page.mouse.move(exit.x + exit.width / 2, exit.y + exit.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(1000);
      await page.mouse.up();
      await page.waitForSelector('.walk-pocket', { state: 'detached' });
      assert.deepEqual(await page.$$eval('meta[name="theme-color"]', all => all.map(m => m.content)), [
        '#ffffff',
        '#123447',
      ]);
      // Walking on to it tells it.
      await context.setGeolocation(MAISON_DOOR);
      await page.waitForFunction(() => window.__said.includes('La Maison Carrée. Un temple romain.'));
      await page.waitForFunction(text => document.querySelector('.walk-now h2')?.textContent === text, t.walkingNow);
      assert.equal(await page.evaluate(() => window.__vibrated.length), 2);
      // Stopped: the music pauses and the screen may sleep.
      await page.click('[data-action="walk-stop"]');
      await page.waitForFunction(() => window.__awake === false);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${root}: at a visit with a guide, its whole guide is offered on the spot, and played it sets the music aside`, async () => {
    const { page, context, errors } = await open(root, { trip: true });
    try {
      await page.click('[data-action="walk-start"]');
      // The visit comes before the arena at the same door: its introduction told, then its whole guide offered, by voice and
      // on the page.
      await page.waitForSelector('.walk-offer[data-place="visit:V1"] [data-action="guide-start"]');
      assert.ok((await page.textContent('.walk-offer')).includes(t.offer), await page.textContent('.walk-offer'));
      await page.waitForFunction(() => window.__said.length >= 2);
      const said = await page.evaluate(() => window.__said);
      assert.equal(said[0], 'Les Arènes en 3 étapes. Bienvenue aux Arènes.');
      assert.match(said[1], t.ready);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-offer.png` });
      assert.deepEqual(await axe(page), []);
      // From the pocket: a tap does nothing, a finger held tells the whole guide, step after step, the radio paused.
      await page.click('[data-action="walk-pocket"]');
      const held = page.locator('.walk-pocket [data-action="walk-pocket-guide"]');
      assert.equal((await held.textContent()).trim(), t.pocketGuide);
      const before = await page.evaluate(() => window.__said.length);
      await held.tap();
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => window.__said.length), before, 'a tap does not start it');
      const box = await held.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(1000);
      await page.mouse.up();
      await page.waitForFunction(() => window.__said.some(x => x.includes('La piste')), null, { timeout: 15000 });
      const told = await page.evaluate(n => window.__said.slice(n).join(' | '), before);
      assert.ok(told.indexOf('La façade') < told.indexOf('Les gradins') && told.indexOf('Les gradins') < told.indexOf('La piste'), told); // prettier-ignore
      assert.ok(await page.evaluate(() => document.querySelector('audio.walk-radio').paused));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-pocket-guide.png` });
      const exit = await page.locator('.walk-pocket [data-action="walk-unpocket"]').boundingBox();
      await page.mouse.move(exit.x + exit.width / 2, exit.y + exit.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(1000);
      await page.mouse.up();
      await page.waitForSelector('.walk-pocket', { state: 'detached' });
      // Played: the radio pauses and the guide's player opens.
      await page.click('.walk-offer [data-action="guide-start"]');
      await page.waitForSelector('[data-guide-player="full"]');
      assert.ok(await page.evaluate(() => document.querySelector('audio.walk-radio').paused));
      await page.click('[data-action="guide-close"]');
      // Set aside: the offer goes.
      await page.click('[data-action="walk-offer-dismiss"]');
      await page.waitForSelector('.walk-offer', { state: 'detached' });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${root}: the walker's own Spotify app, signed in once, paused while a place is told and played again after`, async () => {
    const spotify = { calls: [] };
    const { page, context, errors } = await open(root, { spotify });
    try {
      await page.click('[data-music="spotify"]');
      // No player embedded: the app's way, and Spotify's sign-in.
      assert.equal(await page.locator('.walk-spotify iframe').count(), 0);
      await page.click('[data-action="spotify-sign-in"]');
      // Back from Spotify: signed in, Spotify still chosen, the address clean, what plays on the phone shown.
      await page.waitForSelector('.walk-spotify-app[data-spotify="signed"]');
      assert.equal(spotify.authorize.client_id, SPOTIFY_CLIENT);
      assert.equal(spotify.authorize.code_challenge_method, 'S256');
      assert.equal(spotify.authorize.scope, 'user-read-playback-state user-modify-playback-state');
      assert.equal(spotify.authorize.redirect_uri, `${origin}/spotify/callback`);
      assert.equal(spotify.token.redirect_uri, `${origin}/spotify/callback`);
      // Back through the one address registered at Spotify, to the walk in the language the walker left it from.
      assert.equal(new URL(page.url()).pathname, root);
      assert.equal(spotify.token.grant_type, 'authorization_code');
      assert.equal(spotify.token.code, 'THE-CODE');
      assert.ok(spotify.token.code_verifier?.length >= 43, JSON.stringify(spotify.token));
      assert.equal(new URL(page.url()).search, '');
      assert.equal(await page.getAttribute('[data-music="spotify"]', 'aria-pressed'), 'true');
      await page.waitForFunction(
        text => document.querySelector('.walk-spotify-now')?.textContent.includes(text),
        t.playing,
      );
      assert.ok((await page.textContent('.walk-spotify-now')).includes('Teardrop · Massive Attack'));
      assert.equal(await page.evaluate(() => Boolean(localStorage.getItem('akoste.spotify'))), true);
      assert.deepEqual(await axe(page), []);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-spotify-app.png` });
      // Walking: the app plays, pauses while the arena is told, and plays again after.
      await page.click('[data-action="walk-start"]');
      await page.waitForFunction(() => window.__said.length >= 1);
      await page.waitForTimeout(300);
      const driven = spotify.calls.filter(c => c.startsWith('PUT'));
      assert.deepEqual(driven.slice(0, 3), ['PUT /me/player/play', 'PUT /me/player/pause', 'PUT /me/player/play']);
      // Its own round button pauses the app, as the guide's mini player does.
      await page.click('[data-action="spotify-play"][aria-pressed="true"]');
      await page.waitForSelector('[data-action="spotify-play"][aria-pressed="false"]');
      await page.waitForTimeout(200);
      assert.equal(spotify.calls.filter(c => c.startsWith('PUT')).at(-1), 'PUT /me/player/pause');
      await page.click('[data-action="walk-stop"]');
      // Signed out: the tokens leave the device.
      await page.click('[data-action="spotify-sign-out"]');
      assert.equal(await page.evaluate(() => localStorage.getItem('akoste.spotify')), null);
      await page.waitForSelector('[data-action="spotify-sign-in"]');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${root}: a place picked on the map, the way in the pocket, the map enlarged, and the turns said over Spotify turned down`, async () => {
    const spotify = { calls: [] };
    const { page, context, errors, routed } = await open(root, { spotify, places: [...PLACES, TEMPLE] });
    try {
      await page.click('[data-music="spotify"]');
      await page.click('[data-action="spotify-sign-in"]');
      await page.waitForSelector('.walk-spotify-app[data-spotify="signed"]');
      await page.click('[data-action="walk-start"]');
      // The temple, picked on the map of the places around: its way, and the walk leads there.
      await page.click('[data-action="walk-map"]');
      await page.click('.walk-route-place[data-place="temple"]');
      await page.waitForSelector('.walk-next[data-place="temple"]');
      await page.waitForSelector('.walk-way[data-way="drawn"]');
      assert.match(routed.at(-1), /;4\.3495,43\.8405\?/);
      await page.waitForFunction(text => window.__said.includes(text), t.turnSaid);
      await page.waitForTimeout(400);
      const volumes = spotify.calls.filter(c => c.startsWith('PUT /me/player/volume'));
      assert.deepEqual(volumes, ['PUT /me/player/volume?volume_percent=30', 'PUT /me/player/volume?volume_percent=70']);
      // The map enlarged to the whole screen, and back with Escape.
      await page.click('[data-action="walk-map-big"]');
      const big = await page.locator('.walk-art.big').boundingBox();
      assert.deepEqual([big.x, big.y, big.width, big.height], [0, 0, 375, 812]);
      assert.equal(await page.getAttribute('[data-action="walk-map-big"]', 'aria-pressed'), 'true');
      assert.deepEqual(await axe(page), []);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-map-big.png` });
      await page.keyboard.press('Escape');
      await page.waitForSelector('.walk-art.big', { state: 'detached' });
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-ahead.png`, fullPage: true });
      // In the pocket, the next turn of the way in the arrow's place.
      await page.click('[data-action="walk-pocket"]');
      await page.waitForSelector('.walk-pocket .walk-pocket-way');
      assert.equal((await page.textContent('.walk-pocket-way')).trim(), t.turn);
      assert.equal(await page.locator('.walk-pocket-arrow').count(), 0);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-pocket-way.png` });
      const exit = await page.locator('.walk-pocket-exit').boundingBox();
      await page.mouse.move(exit.x + exit.width / 2, exit.y + exit.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(1000);
      await page.mouse.up();
      await page.waitForSelector('.walk-pocket', { state: 'detached' });
      // The arrow on the right of where the walk leads, and « Annuler », among the pills, gives it up: the way and the place gone.
      const place = await page.locator('.walk-next h2').boundingBox();
      const arrow = await page.locator('.walk-next .walk-arrow').boundingBox();
      assert.ok(arrow.x > place.x + place.width / 2, 'the arrow is on the right');
      // The distance once, under the progress, not again under the place.
      assert.equal(await page.locator('.walk-next .guide-artist').count(), 0);
      assert.match(await page.textContent('.guide-times'), /km|m/);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-going.png` });
      await page.click('.walk-chips [data-action="walk-way-close"]');
      await page.waitForSelector('.walk-next', { state: 'detached' });
      assert.equal(await page.locator('.walk-way').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${root}: a way the routing service does not answer says so, and leaves Google Maps`, async () => {
    const { page, context, errors, routed } = await open(root, { way: false });
    try {
      await page.click('[data-action="walk-start"]');
      await page.click('[data-action="walk-map"]');
      await page.click('.walk-route-place[data-place="maison"]');
      await page.waitForSelector('.walk-way[data-way="failed"]');
      assert.ok((await page.textContent('.walk-way')).includes(t.wayFailed));
      assert.equal(await page.locator('.walk-way [data-action="walk-google"]').count(), 1);
      assert.equal(routed.length, 1);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${root}: a Spotify account without Premium is told to choose the radio`, async () => {
    const spotify = { calls: [], premium: false };
    const { page, context, errors } = await open(root, { spotify });
    try {
      await page.evaluate(() =>
        localStorage.setItem(
          'akoste.spotify',
          JSON.stringify({ access: 'AT', refresh: 'RT', expiresAt: Date.now() + 3600000 }),
        ),
      );
      await page.reload();
      await page.click('[data-music="spotify"]');
      await page.click('[data-action="spotify-refresh"]');
      await page.waitForFunction(
        text => document.querySelector('.walk-spotify-now')?.textContent.includes(text),
        t.premium,
      );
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
      // The radio as the Spotify app shows: its own round button plays and pauses the stream, which plays unseen.
      assert.equal(await page.isVisible('audio.walk-radio'), false);
      await page.evaluate(() => {
        const stream = document.querySelector('audio.walk-radio');
        stream.play = () => (stream.dispatchEvent(new Event('play')), Promise.resolve());
        stream.pause = () => stream.dispatchEvent(new Event('pause'));
      });
      await page.click('[data-action="radio-play"][aria-pressed="false"]');
      await page.waitForSelector('.walk-radio-card.playing [data-action="radio-play"][aria-pressed="true"]');
      assert.deepEqual(await axe(page), []);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk-${lang}-radio.png`, fullPage: true });
      await page.click('[data-action="radio-play"]');
      await page.waitForSelector('[data-action="radio-play"][aria-pressed="false"]');
      await page.click('[data-action="walk-start"]');
      await page.waitForFunction(text => document.querySelector('#alert')?.textContent.includes(text), t.notOpen);
      assert.equal(await page.locator('[data-action="walk-start"]').count(), 1);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
