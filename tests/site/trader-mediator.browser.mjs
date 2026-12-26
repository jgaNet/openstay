// A professional host's consumer mediator (terms, article 6.9), in a real browser (Chromium, through Playwright): a traveller reads
// it on a listing, as a link to its site opened in a new tab, with every text escaped; a host names it in the trader information
// form of the hotels page, and leaves it out for none — in both languages, with axe's WCAG 2.2 AA rules. The API is a fake answered
// here: nothing outside is reached. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page.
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

const RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
const MEDIATOR = { name: 'Médiateur <b>du</b> tourisme & du voyage', website: 'https://www.mtv.travel/?a=1&b="2"' };
const TRADER = {
  legalName: 'Acme Lodging SARL',
  registrationNumber: 'RCS 812 345 678',
  address: '1 quai de la Fosse, Nantes',
};

/** The fake API's state: the listing, its host's trader information, what was sent, and the refusal the next command meets. */
function world({ mediator = MEDIATOR, trader = true, refuse = null, roles = ['host'] } = {}) {
  const declared = trader ? { ...TRADER, mediator } : null;
  return {
    refuse,
    roles,
    sent: [],
    trader: declared,
    listing: {
      id: 'l1',
      hostId: 'h1',
      organisationId: null,
      title: 'A room by the harbour',
      description: 'A room, a window, and the harbour.',
      language: 'fr',
      defaultLanguage: 'fr',
      city: 'Nantes',
      country: 'FR',
      capacity: 2,
      bedrooms: null,
      beds: null,
      bathrooms: null,
      nightlyPrice: 8000,
      free: false,
      freeMaxNights: null,
      freeCardRequired: false,
      cleaningFee: 0,
      currency: 'EUR',
      cancellationPolicy: 'flexible',
      status: 'published',
      suspendedBy: null,
      minNights: 1,
      maxNights: 30,
      touristTax: 0,
      bookingMode: 'instant',
      amenities: [],
      settings: [],
      houseRules: RULES,
      photos: [],
      visibility: 'listed',
      verified: false,
      verifiedAt: null,
      location: null,
      rating: null,
      trader: declared,
      cityTouristTax: null,
      example: false,
    },
  };
}

function answer(w, method, url, body) {
  const [path] = url.slice(API.length).split('?');
  const json = (status, data) => ({ status, data });
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/accounts/me')
    return json(200, { id: 'h1', email: 'host@example.com', roles: w.roles, emailVerified: true, twoFactor: false, language: 'fr' }); // prettier-ignore
  if (method === 'POST' && path === '/hosts/me/trader/clear') {
    w.sent.push({ method, path, body });
    w.trader = null;
    return json(200, null);
  }
  if (method === 'GET' && path === '/listings/l1') return json(200, w.listing);
  if (method === 'GET' && path === '/listings/l1/reviews') return json(200, []);
  if (method === 'GET' && path === '/listing-settings') return json(200, []);
  if (method === 'GET' && path === '/hosts/h1/rating') return json(200, null);
  if (method === 'GET' && path === '/listings/l1/calendar') return json(200, []);
  if (method === 'GET' && path === '/organisations/mine') return json(200, [{ id: 'o1', name: 'Acme', role: 'owner' }]);
  if (method === 'GET' && path === '/establishments/mine') return json(200, []);
  if (method === 'GET' && path === '/hosts/me/trader')
    return w.trader ? json(200, w.trader) : json(404, { message: 'Trader information not found' });
  if (method === 'PUT' && path === '/hosts/me/trader') {
    w.sent.push({ method, path, body });
    if (w.refuse) return json(422, { message: 'Refused', error: w.refuse });
    w.trader = { ...body, mediator: body.mediator ?? null };
    return json(200, null);
  }
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in, with every outside request answered by the fake API or mocked. */
async function open(path, { w = world(), wait, device = { viewport: { width: 1280, height: 900 } } } = {}) {
  const context = await browser.newContext(device);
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
      const { status, data } = answer(w, request.method(), url, body);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: data === undefined || data === null ? 'null' : JSON.stringify(data),
      });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
  const page = await context.newPage();
  page.on('dialog', dialog => dialog.accept());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  if (wait) await page.waitForSelector(wait);
  return { page, context, errors, w };
}

/** axe's findings on the page, or on the part of it `scope` names (the host page's other tools are held elsewhere). */
async function axe(page, scope = null) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async scope => {
    const result = await window.axe.run(scope ? document.querySelector(scope) : document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  }, scope);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

for (const { prefix, lang, label } of [
  { prefix: '', lang: 'fr', label: 'Médiateur de la consommation : ' },
  { prefix: '/en', lang: 'en', label: 'Consumer mediator: ' },
]) {
  test(`${lang}: a traveller reads the host's consumer mediator on the listing, as a link opened in a new tab`, async () => {
    const { page, context, errors } = await open(`${prefix}/listing/#l1`, {
      wait: '#trust-more-btn',
    });
    try {
      // The mediator is with the whole guarantees, behind « En savoir plus ».
      await page.click('#trust-more-btn');
      const item = page.locator('#trust li', { hasText: label });
      assert.equal(await item.count(), 1);
      assert.equal(await item.textContent(), `${label}${MEDIATOR.name} (${MEDIATOR.website}).`);
      assert.equal(await item.locator('b').count(), 0, 'the name is text, never markup');
      const link = item.locator('a');
      assert.equal(await link.getAttribute('href'), MEDIATOR.website);
      assert.equal(await link.getAttribute('target'), '_blank');
      assert.equal(await link.getAttribute('rel'), 'noopener');
      assert.deepEqual(await axe(page, '#trust'), []);
      await shot(page, `mediator-listing-${lang}`);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

for (const { prefix, lang, short, tags, never, more, full } of [
  {
    prefix: '',
    lang: 'fr',
    short: ['Paiement gardé jusqu’au séjour', 'Coordonnées masquées', 'Réclamation 14 jours'],
    tags: [['Pas encore vérifiée', 'no'], ['Pas encore d’avis', 'no'], ['Hôte sans avis', 'no'], ['Hôte particulier', 'no']], // prettier-ignore
    never: 'Ne payez jamais hors d’Akoste.',
    more: 'En savoir plus',
    full: /n'est versé à l'hôte qu'au début du séjour/,
  },
  {
    prefix: '/en',
    lang: 'en',
    short: ['Payment held until the stay', 'Contact details hidden', '14-day claims'],
    tags: [['Not verified yet', 'no'], ['No reviews yet', 'no'], ['Host without reviews', 'no'], ['Private host', 'no']], // prettier-ignore
    never: 'Never pay outside Akoste.',
    more: 'Learn more',
    full: /paid to the host only when the stay begins/,
  },
]) {
  test(`${lang}: why one can book in confidence fits a phone in a few lines, the rest behind « En savoir plus »`, async () => {
    const { page, context, errors } = await open(`${prefix}/listing/#l1`, {
      w: world({ trader: false, mediator: null }),
      wait: '#trust .trust-signals',
      device: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
    });
    try {
      const texts = sel => page.$$eval(sel, els => els.map(e => e.textContent.trim()));
      assert.deepEqual(await texts('#trust .trust-short li'), short);
      // Their pictures are drawn, never read aloud.
      assert.equal(await page.locator('#trust svg.trust-icon:not([aria-hidden="true"])').count(), 0);
      assert.deepEqual(
        await page.$$eval('#trust .trust-signals li', els => els.map(e => [e.textContent.trim(), e.className])),
        tags,
      );
      // The rule against paying elsewhere stays in sight, in a sentence; the way to write to the host too.
      assert.equal((await page.textContent('#trust .trust-never')).trim(), never);
      assert.equal(await page.isVisible('#contact-host'), true);
      // From the title to the button that writes to the host: under 420px (two screens with nine long sentences).
      const [top, bottom] = await page.$eval('#trust', el => [
        el.querySelector('h3').getBoundingClientRect().top,
        el.querySelector('#contact-host').getBoundingClientRect().bottom,
      ]);
      assert.ok(bottom - top < 420, `${Math.round(bottom - top)}px`);
      // The whole sentences, the full rule and the report, behind « En savoir plus ».
      assert.equal((await page.textContent('#trust-more-btn')).trim(), more);
      assert.equal(await page.getAttribute('#trust-more-btn', 'aria-expanded'), 'false');
      assert.equal(await page.isVisible('#trust .trust-rule'), false);
      assert.equal(await page.isVisible('#trust .report summary'), false);
      // The shortcuts at the bottom of the screen are left out of the picture of the block.
      if (SHOTS) await page.addStyleTag({ content: '.tabbar { display: none }' });
      if (SHOTS) await page.locator('#trust').screenshot({ path: join(SHOTS, `trust-phone-${lang}.png`) });
      await page.click('#trust-more-btn');
      assert.equal(await page.getAttribute('#trust-more-btn', 'aria-expanded'), 'true');
      assert.match(await page.textContent('#trust .trust-more .trust-list'), full);
      assert.equal(await page.isVisible('#trust .trust-rule'), true);
      assert.equal(await page.isVisible('#trust .report summary'), true);
      assert.deepEqual(await axe(page, '#trust'), []);
      if (SHOTS) await page.locator('#trust').screenshot({ path: join(SHOTS, `trust-phone-open-${lang}.png`) });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('a listing whose host named no mediator shows none', async () => {
  const { page, context, errors } = await open('/listing/#l1', {
    w: world({ mediator: null }),
    wait: '#trust .trust-signals',
  });
  try {
    assert.equal(await page.locator('#trust li', { hasText: 'Médiateur' }).count(), 0);
    assert.match(await page.textContent('#trust'), /Acme Lodging SARL/);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

for (const { prefix, lang, hint, done, update } of [
  { prefix: '', lang: 'fr', hint: 'article 6.9 des conditions', done: 'Vos informations de professionnel sont déclarées.', update: 'Modifier mes informations de professionnel' }, // prettier-ignore
  { prefix: '/en', lang: 'en', hint: 'article 6.9 of the terms', done: 'Your trader information is declared.', update: 'Change my trader information' }, // prettier-ignore
]) {
  test(`${lang}: a host names its consumer mediator with its trader information, and leaves it out for none`, async () => {
    const { page, context, w, errors } = await open(`${prefix}/hotels/`, {
      w: world({ trader: false }),
      wait: '#setup details summary',
    });
    try {
      await page.click('#setup details summary');
      assert.match(await page.textContent('#setup .trader-form'), new RegExp(hint));
      await page.fill('.trader-form input[name=legalName]', TRADER.legalName);
      await page.fill('.trader-form input[name=registrationNumber]', TRADER.registrationNumber);
      await page.fill('.trader-form input[name=address]', TRADER.address);
      await page.fill('.trader-form input[name=mediatorName]', ' Médiateur du tourisme et du voyage ');
      await page.fill('.trader-form input[name=mediatorWebsite]', 'https://www.mtv.travel');
      assert.deepEqual(await axe(page, '#setup'), []);
      await shot(page, `mediator-form-${lang}`);
      await page.click('.trader-form button[type=submit]');
      await page.waitForSelector(`#alert:has-text("${done}")`);
      assert.deepEqual(w.sent.at(-1).body, {
        ...TRADER,
        mediator: { name: 'Médiateur du tourisme et du voyage', website: 'https://www.mtv.travel' },
      });

      // Declared, the form is there again, filled with what was declared: emptying the mediator's two fields sends none.
      await page.click(`#setup details summary:has-text("${update}")`);
      assert.equal(await page.inputValue('.trader-form input[name=mediatorWebsite]'), 'https://www.mtv.travel');
      await page.fill('.trader-form input[name=mediatorName]', '');
      await page.fill('.trader-form input[name=mediatorWebsite]', '');
      await page.click('.trader-form button[type=submit]');
      await page.waitForSelector(`#alert:has-text("${done}")`);
      assert.equal(w.sent.length, 2);
      assert.deepEqual(w.sent.at(-1).body, { ...TRADER, mediator: null });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('a refusal of the mediator is told in the page’s words', async () => {
  const { page, context, errors } = await open('/hotels/', {
    w: world({ trader: false, refuse: 'TraderMediatorWebsite' }),
    wait: '#setup details summary',
  });
  try {
    await page.click('#setup details summary');
    await page.fill('.trader-form input[name=legalName]', TRADER.legalName);
    await page.fill('.trader-form input[name=registrationNumber]', TRADER.registrationNumber);
    await page.fill('.trader-form input[name=address]', TRADER.address);
    await page.fill('.trader-form input[name=mediatorName]', 'MTV');
    await page.fill('.trader-form input[name=mediatorWebsite]', 'http://www.mtv.travel');
    await page.click('.trader-form button[type=submit]');
    await page.waitForSelector('#alert:has-text("adresse https://")');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

for (const { prefix, lang, declared, cleared, update, hint } of [
  { prefix: '', lang: 'fr', declared: 'Vos informations de professionnel sont déclarées', cleared: 'Vos informations de professionnel sont retirées.', update: 'Mettre à jour', hint: 'article 6.9' }, // prettier-ignore
  { prefix: '/en', lang: 'en', declared: 'Your professional information is declared', cleared: 'Your professional information is removed.', update: 'Update', hint: 'article 6.9' }, // prettier-ignore
]) {
  test(`${lang}: a host declares its trader information, with its mediator, from the account page, and removes it`, async () => {
    const { page, context, w, errors } = await open(`${prefix}/account/`, {
      w: world({ trader: false }),
      wait: 'html.is-host details[data-fold=professional] > summary',
    });
    try {
      // The card is folded under its title, as every card of the account page but the identity: the host opens it.
      await page.click('details[data-fold=professional] > summary');
      const section = page.locator('section[aria-labelledby=trader-title]');
      assert.ok(await section.isVisible());
      assert.match(await section.textContent(), new RegExp(hint));
      assert.equal(await page.isHidden('#trader-clear'), true);
      await page.fill('#trader-legalName', TRADER.legalName);
      await page.fill('#trader-registrationNumber', TRADER.registrationNumber);
      await page.fill('#trader-address', TRADER.address);
      await page.fill('#trader-mediatorName', ' Médiateur du tourisme et du voyage ');
      await page.fill('#trader-mediatorWebsite', 'https://www.mtv.travel');
      assert.deepEqual(await axe(page, 'section[aria-labelledby=trader-title]'), []);
      await page.click('#trader-submit');
      await page.waitForSelector(`#alert:has-text("${declared}")`);
      assert.deepEqual(w.sent.at(-1).body, {
        ...TRADER,
        mediator: { name: 'Médiateur du tourisme et du voyage', website: 'https://www.mtv.travel' },
      });
      // Declared, the form says so, keeps what was declared, and offers to change it or to remove it.
      await page.waitForSelector('#trader-tag:not([hidden])');
      assert.equal((await page.textContent('#trader-submit')).trim(), update);
      assert.equal(await page.inputValue('#trader-mediatorWebsite'), 'https://www.mtv.travel');
      await shot(page, `trader-account-${lang}`);
      await page.click('#trader-clear');
      await page.waitForSelector(`#alert:has-text("${cleared}")`);
      assert.deepEqual(w.sent.at(-1), { method: 'POST', path: '/hosts/me/trader/clear', body: undefined });
      await page.waitForSelector('#trader-clear[hidden]', { state: 'attached' });
      assert.equal(await page.inputValue('#trader-legalName'), '');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('a traveller who is not a host sees no trader form on the account page, and none is asked for', async () => {
  const { page, context, errors } = await open('/account/', { w: world({ roles: ['traveller'] }), wait: '#me-email' });
  const asked = [];
  page.on('request', r => r.url().includes('/hosts/me/trader') && asked.push(r.url()));
  try {
    await page.waitForFunction(() => document.getElementById('me-email').textContent.length > 0);
    await page.waitForTimeout(300);
    assert.equal(await page.isVisible('#form-trader'), false);
    assert.deepEqual(asked, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a refusal of the trader information on the account page is told in the page’s words', async () => {
  const { page, context, errors } = await open('/account/', {
    w: world({ trader: false, refuse: 'TraderMediatorWebsite' }),
    wait: 'html.is-host details[data-fold=professional] > summary',
  });
  try {
    await page.click('details[data-fold=professional] > summary');
    await page.fill('#trader-legalName', TRADER.legalName);
    await page.fill('#trader-registrationNumber', TRADER.registrationNumber);
    await page.fill('#trader-address', TRADER.address);
    await page.fill('#trader-mediatorName', 'MTV');
    await page.fill('#trader-mediatorWebsite', 'http://www.mtv.travel');
    await page.click('#trader-submit');
    await page.waitForSelector('#alert:has-text("https://")');
    assert.equal((await page.textContent('#trader-submit')).trim(), 'Déclarer');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the account page folds each card under its title, and opens one from the address', async () => {
  const { page, context, errors } = await open('/account/#professional', {
    w: world({ trader: true }),
    wait: 'html.is-host #trader-tag:not([hidden])',
  });
  try {
    const folds = await page.$$eval('details.fold', all => Object.fromEntries(all.map(d => [d.dataset.fold, d.open])));
    assert.deepEqual(folds, {
      identity: true,
      verification: false,
      terms: false, // no version is published here: nothing is left to do in it
      professional: true, // the address names it
      security: false,
      sessions: false,
      assistants: false,
      notifications: false,
      data: false,
      closing: false,
    });
    assert.equal(await page.isVisible('#trader-legalName'), true);
    assert.equal(await page.isVisible('#sessions-end'), false);
    await page.click('details[data-fold=professional] > summary');
    assert.equal(await page.isVisible('#trader-legalName'), false);
    await page.evaluate(() => (location.hash = '#sessions'));
    await page.waitForSelector('#sessions-end', { state: 'visible' });
    assert.deepEqual(await axe(page, 'main'), []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
