// The traveller's passport (ADR 145), in a real browser (Chromium, through Playwright): the page in both languages, on a phone and on
// a desktop, in the light and the dark scheme — the card a host sees, built from what the API answers, with only the elements
// shown; an element shown or hidden; the description, the photo and the preferences sent as the API takes them; a refusal in the
// page's words; a visitor who is not signed in sent to sign in and back — with axe's WCAG 2.2 AA rules. The API is a fake answered
// here: nothing outside is reached. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page and scheme.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.SCREENSHOTS || '';
const API = 'https://api.akoste.exostic.com/v1';

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' }; // prettier-ignore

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
const DESKTOP = { viewport: { width: 1280, height: 900 } };

// A 1×1 PNG, the photo the fake API answers.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'); // prettier-ignore

/** The fake API's state: the traveller's passport, what was sent, and the refusal the next command meets, if any. */
function world({ refuse = null } = {}) {
  return {
    refuse,
    dialogs: [],
    sent: [],
    passport: {
      accountId: 't1',
      opened: true,
      firstName: 'Camille',
      lastName: 'durand',
      presentation: 'Infirmière, j’aime les villes à pied.',
      languages: ['français', 'anglais'],
      city: 'Lyon',
      photo: { id: 'p1', url: '/accounts/passport-photos/p1' },
      shown: ['photo', 'presentation', 'stamps'],
      visas: { emailVerified: true, twoFactor: false },
      welcome: { on: '2026-03-14' },
      stamps: [
        { bookingId: 'b2', city: 'Porto', country: 'PT', month: '2026-11', appreciation: 'bon-vivant' },
        { bookingId: 'b1', city: 'Lisbonne', country: 'PT', month: '2026-04', appreciation: null },
      ],
      since: '2026-04',
      preferences: { adults: 2, children: 0, pet: false, settings: ['sea-view'], currency: null },
    },
  };
}

function answer(w, method, url, body, request) {
  const [path] = url.slice(API.length).split('?');
  const json = (status, data) => ({ status, data });
  const refused = () => (w.refuse ? json(200, null) && { status: 202, data: { operationId: 'refused' } } : null);
  const done = () => ({ status: 202, data: { operationId: 'ok' } });
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/accounts/me/passport') return json(200, w.passport);
  // The passport a host reads: what the traveller shows (the photo, the presentation, the stamps), the name already made.
  if (method === 'GET' && path === '/accounts/t1/passport') {
    const { accountId, visas, welcome, photo, presentation, stamps } = w.passport;
    return json(200, { accountId, name: 'Camille D.', visas, welcome, photo, presentation, stamps });
  }
  if (method === 'GET' && path === '/accounts/x9/passport') return json(403, { error: 'PassportNotShared' });
  if (method === 'GET' && path === '/accounts/t1/guest-reviews') return json(200, [{ rating: 5 }, { rating: 4 }]);
  if (method === 'GET' && path === '/accounts/passport-photos/p1') return { status: 200, image: PNG };
  if (method === 'GET' && path === '/listing-settings')
    return json(200, [
      {
        family: 'view',
        label: 'Vue',
        settings: [
          { name: 'sea-view', label: 'Vue mer' },
          { name: 'garden', label: 'Jardin' },
        ],
      },
    ]);
  if (method === 'GET' && path === '/operations/ok') return json(200, { status: 'SUCCESS', result: null });
  if (method === 'GET' && path === '/operations/refused') return json(200, { status: 'ERROR', error: w.refuse });
  if (path.startsWith('/accounts/me/passport')) {
    w.sent.push({ method, path, body: body ?? (request.postDataBuffer() ? 'bytes' : undefined) });
    const no = refused();
    if (no) return no;
    if (path === '/accounts/me/passport/visibility') {
      const shown = new Set(w.passport.shown);
      for (const [k, v] of Object.entries(body.shown)) {
        if (v) shown.add(k);
        else shown.delete(k);
      }
      w.passport.shown = [...shown];
    }
    if (path === '/accounts/me/passport' && method === 'PUT') Object.assign(w.passport, body);
    if (path === '/accounts/me/passport/preferences') w.passport.preferences = body;
    if (path === '/accounts/me/passport/photo' && method === 'PUT')
      w.passport.photo = { id: 'p1', url: '/accounts/passport-photos/p1' };
    return done();
  }
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in unless `signedIn` is false, with every outside request answered by the fake API or mocked. */
async function open(
  path,
  { device = DESKTOP, colorScheme = 'light', w = world(), wait, notifications, dialogs = true, signedIn = true } = {},
) {
  const context = await browser.newContext({ ...device, colorScheme });
  // Headless Chromium answers every page that notifications are denied: a test of a browser that has not asked yet says so.
  if (notifications)
    await context.addInitScript(
      state => Object.defineProperty(Notification, 'permission', { get: () => state }),
      notifications,
    );
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      let body;
      try {
        body = request.postData() ? JSON.parse(request.postData()) : undefined;
      } catch {
        body = undefined;
      }
      const { status, data, image } = answer(w, request.method(), url, body, request);
      if (image) return route.fulfill({ status, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: image }); // prettier-ignore
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: data === undefined || data === null ? '' : JSON.stringify(data),
      });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  if (signedIn) await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
  const page = await context.newPage();
  page.on('dialog', dialog => (w.dialogs.push(dialog.message()), dialogs ? dialog.accept() : dialog.dismiss()));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const response = await page.goto(`${origin}${path}`);
  if (wait) await page.waitForSelector(wait);
  return { page, context, response, errors, w };
}

async function axe(page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  });
}

async function fits(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `the page is ${overflow}px wider than the screen`);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

for (const { path, lang, h1, since, month } of [
  { path: '/passport/', lang: 'fr', h1: 'Mon passeport', since: /depuis avril 2026/, month: /avr\. 2026/ },
  { path: '/en/passport/', lang: 'en', h1: 'My passport', since: /since April 2026/, month: /Apr 2026/ },
]) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${path} on a ${deviceName}, ${colorScheme}: the card a host sees and its settings, fits, and passes axe`, async () => {
        const { page, context, response, errors } = await open(path, { device, colorScheme, wait: '#card-body h2' });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('h1')).trim(), h1);
          // The name as a host reads it, the photo shown, the city and the date hidden, the stamps shown.
          assert.equal((await page.textContent('#card-body h2')).trim(), 'Camille D.');
          assert.equal(await page.locator('#card-body img.face').count(), 1);
          assert.doesNotMatch(await page.textContent('#card-body'), /Lyon/);
          assert.doesNotMatch(await page.textContent('#card-body'), since);
          assert.equal(await page.locator('#card-body .stamp').count(), 3);
          // Ink stamps: the appreciation its host gave on the band, the month in small; the country on the carnet's (ADR 146).
          const labels = async where =>
            page
              .locator(`${where} .stamp svg[role=img]`)
              .evaluateAll(all => all.map(each => each.getAttribute('aria-label')));
          const [porto, lisbon, welcome] = await labels('#carnet');
          // The welcome stamp, the oldest, last: dated the day it was stamped, in a shape and an ink of its own (ADR 145).
          assert.equal(welcome, lang === 'fr' ? 'Bienvenue, Akoste, 14/03/2026' : 'Welcome, Akoste, 14 Mar 2026');
          assert.equal(await page.locator('#carnet .stamp').last().getAttribute('data-shape'), 'welcome');
          assert.match(await page.locator('#carnet .stamp').last().getAttribute('class'), /ink-welcome/);
          assert.match(
            porto,
            lang === 'fr' ? /^Porto, Portugal, Bon vivant, nov\. 2026$/ : /^Porto, Portugal, Bon vivant, Nov 2026$/,
          );
          assert.match(lisbon, lang === 'fr' ? /^Lisbonne, Portugal, avr\. 2026$/ : /^Lisbonne, Portugal, Apr 2026$/);
          assert.match(await page.locator('#carnet .stamp').first().textContent(), /🍷 BON VIVANT/);
          assert.deepEqual(
            await labels('#card-body'),
            lang === 'fr'
              ? ['Porto, Bon vivant, nov. 2026', 'Lisbonne, avr. 2026', 'Bienvenue, Akoste, 14/03/2026']
              : ['Porto, Bon vivant, Nov 2026', 'Lisbonne, Apr 2026', 'Welcome, Akoste, 14 Mar 2026'],
          );
          assert.equal(await page.locator('.switch[aria-pressed=true]').count(), 3);
          assert.match(lisbon, month);
          assert.equal(await page.inputValue('#adults'), '2');
          assert.equal(await page.isChecked('#settings input[value=sea-view]'), true);
          await fits(page);
          await page.evaluate(() => Promise.all(document.getAnimations().map(each => each.finished)));
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          await shot(page, `passport-${lang}-${deviceName}-${colorScheme}`);
        } finally {
          await context.close();
        }
      });
    }
  }
}

test('the welcome stamp is on the card whatever the traveller hides, and the only stamp of a passport with no stay yet', async () => {
  const w = world();
  Object.assign(w.passport, { shown: [], stamps: [], since: null });
  const { page, context, errors } = await open('/passport/', { wait: '#card-body h2', w });
  try {
    assert.deepEqual(
      await page
        .locator('#card-body .stamp svg[role=img]')
        .evaluateAll(all => all.map(each => each.getAttribute('aria-label'))),
      ['Bienvenue, Akoste, 14/03/2026'],
    );
    assert.equal(await page.locator('#carnet .stamp').count(), 1);
    assert.match(await page.textContent('#carnet'), /Pas encore de tampon de séjour/);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a host opens the passport of a traveller who booked with them: the card alone, as the traveller shows it', async () => {
  const { page, context, w, errors } = await open('/passport/#t1', { wait: '#card-body h2' });
  try {
    assert.equal(await page.textContent('main h1'), 'Passeport du voyageur');
    assert.equal(await page.textContent('#card-body h2'), 'Camille D.');
    const card = await page.textContent('#card-body');
    assert.match(card, /Infirmière, j’aime les villes à pied\./);
    assert.doesNotMatch(card, /Lyon|français/);
    assert.equal(await page.isVisible('#card-body img.face'), true);
    assert.equal(await page.$$eval('#card-body .stamp', s => s.length), 3);
    // Nothing of the traveller's own settings: no form, no toggle, nothing sent.
    assert.equal(await page.isVisible('.passport-side'), false);
    // The cover's line speaks to the traveller about their own passport: the host does not read it.
    assert.equal(await page.isVisible('.pp-cover p'), false);
    assert.equal(await page.isVisible('.pp-cover .kicker'), true);
    assert.deepEqual(w.sent, []);
    assert.deepEqual(await axe(page), []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the passport shows one part at a time, chosen by its tabs or the arrows, so that a phone scrolls through two screens', async () => {
  const { page, context, errors } = await open('/passport/', { wait: '#card-body h2', device: PHONE });
  try {
    const shown = () =>
      page.$$eval('.passport-side [role=tabpanel]', panels => panels.filter(p => !p.hidden).map(p => p.id));
    assert.deepEqual(await shown(), ['passport-panel-sees']);
    assert.equal(await page.isVisible('.switch[data-element=city]'), true);
    assert.equal(await page.isVisible('#describe-save'), false);
    await page.click('#passport-tab-carnet');
    assert.deepEqual(await shown(), ['passport-panel-carnet']);
    assert.equal(await page.getAttribute('#passport-tab-carnet', 'aria-selected'), 'true');
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await shown(), ['passport-panel-prefs']);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'passport-tab-prefs');
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await shown(), ['passport-panel-sees']);
    // Six screens when every part was open one under the other; the card and one part now, the footer included.
    const screens = (await page.evaluate(() => document.documentElement.scrollHeight)) / page.viewportSize().height;
    assert.ok(screens < 4, `${screens.toFixed(1)} screens`);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a passport the API does not show to this account is said so', async () => {
  const { page, context, errors } = await open('/passport/#x9', { wait: '#alert:not([hidden])' });
  try {
    assert.match(await page.textContent('#alert'), /Ce passeport ne vous est pas montré/);
    assert.equal(await page.textContent('#card-body'), '');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a traveller shows the city to a host, and the card shows it', async () => {
  const { page, context, w, errors } = await open('/passport/', { wait: '#card-body h2' });
  try {
    // The traveller's own card says whose eyes it is seen through.
    assert.equal(await page.isVisible('.pp-cover p'), true);
    await page.click('.switch[data-element=city]');
    await page.waitForFunction(() => document.querySelector('#card-body').textContent.includes('Lyon'));
    assert.deepEqual(w.sent, [
      { method: 'PUT', path: '/accounts/me/passport/visibility', body: { shown: { city: true } } },
    ]);
    assert.equal(await page.getAttribute('.switch[data-element=city]', 'aria-pressed'), 'true');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a traveller describes themself, the languages split as typed, and sets their preferences', async () => {
  const { page, context, w, errors } = await open('/passport/', { wait: '#card-body h2' });
  try {
    // The passport is cut into parts shown one at a time: what is described is under « Présentation ».
    await page.click('#passport-tab-describe');
    await page.fill('#languages', 'français,  espagnol , ');
    await page.fill('#city', 'Nantes');
    await page.click('#describe-save');
    await page.waitForSelector('#alert.ok');
    assert.deepEqual(w.sent[0].body, {
      firstName: 'Camille',
      lastName: 'durand',
      presentation: 'Infirmière, j’aime les villes à pied.',
      languages: ['français', 'espagnol'],
      city: 'Nantes',
    });

    await page.click('#passport-tab-prefs');
    await page.fill('#children', '1');
    await page.check('input[name=pet]');
    await page.check('#settings input[value=garden]');
    await page.selectOption('#currency', 'CHF');
    await page.click('#preferences-save');
    await page.waitForFunction(() => document.querySelector('#alert').className.includes('ok'));
    assert.deepEqual(w.sent.at(-1), {
      method: 'PUT',
      path: '/accounts/me/passport/preferences',
      body: { adults: 2, children: 1, pet: true, settings: ['sea-view', 'garden'], currency: 'CHF' },
    });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a photo is sent as its bytes, and a refusal is said in the page’s words', async () => {
  const { page, context, w, errors } = await open('/passport/', { wait: '#card-body h2', w: world({ refuse: 'PassportPhotoRefused' }) }); // prettier-ignore
  try {
    await page.setInputFiles('#photo-file', { name: 'me.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('#alert.error');
    assert.match(await page.textContent('#alert'), /JPEG, PNG ou WebP de 5 Mo au plus/);
    assert.deepEqual(w.sent, [{ method: 'PUT', path: '/accounts/me/passport/photo', body: 'bytes' }]);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

// The report: a photo saved, and the card still on the initial, after a reload too. The card is the host's view and the photo is
// hidden from hosts until shown; the traveller sees their own photo in its panel, is told hosts do not, and can show it there.
test('a saved photo stays visible to its traveller after a reload, hidden from hosts until shown', async () => {
  const w = world();
  w.passport.photo = null;
  w.passport.shown = ['presentation'];
  const { page, context, errors } = await open('/passport/', { wait: '#card-body h2', w });
  try {
    await page.click('#passport-tab-describe');
    assert.equal(await page.isVisible('#photo-own'), false);
    await page.setInputFiles('#photo-file', { name: 'me.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('#alert.ok');
    assert.match(await page.textContent('#alert'), /Elle reste cachée aux hôtes tant que vous ne la montrez pas/);
    const loaded = () => page.$eval('#photo-preview', img => img.complete && img.naturalWidth > 0);
    await page.waitForFunction(() => document.querySelector('#photo-preview')?.naturalWidth > 0);
    assert.match(await page.textContent('#photo-state'), /Cachée aux hôtes/);
    assert.equal(await page.locator('#card-body img.face').count(), 0);

    await page.reload();
    await page.waitForSelector('#card-body h2');
    await page.click('#passport-tab-describe');
    await page.waitForFunction(() => document.querySelector('#photo-preview')?.naturalWidth > 0);
    assert.equal(await loaded(), true);
    assert.equal(await page.isVisible('#photo-own'), true);

    await page.click('#photo-show');
    await page.waitForSelector('#card-body img.face');
    assert.equal(await page.$eval('#card-body img.face', img => img.naturalWidth > 0), true);
    assert.match(await page.textContent('#photo-state'), /Les hôtes à qui vous faites une demande la voient/);
    assert.equal(await page.isVisible('#photo-show'), false);
    assert.deepEqual(w.passport.shown.sort(), ['photo', 'presentation']);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

// The passport answers the photo inline (dataUrl), as the API does: the page shows it without reading the bytes again.
test('a photo the passport answers inline is shown as it is', async () => {
  const w = world();
  w.passport.photo = {
    id: 'p1',
    url: '/accounts/passport-photos/none',
    dataUrl: 'data:image/png;base64,' + PNG.toString('base64'),
  };
  const { page, context, errors } = await open('/passport/', { wait: '#card-body img.face', w });
  try {
    assert.equal(await page.$eval('#card-body img.face', img => img.src.startsWith('data:image/png')), true);
    assert.equal(await page.$eval('#photo-preview', img => img.src.startsWith('data:image/png')), true);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a visitor who is not signed in is sent to sign in, and back to the passport', async () => {
  const { page, context } = await open('/en/passport/', { signedIn: false });
  try {
    await page.waitForURL(/\/en\/login\//);
    assert.match(page.url(), /next=%2Fen%2Fpassport%2F/);
  } finally {
    await context.close();
  }
});
