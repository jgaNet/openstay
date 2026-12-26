// Free hosting (the free-hosting storm), in a real browser (Chromium, through Playwright): a host makes a listing free, with the longest
// stay it takes, and gives it a price again; a traveller reads a free listing as free, and asks for a stay with an introduction the
// request page shows its host; a refusal in the page's words — in both languages, with axe's WCAG 2.2 AA rules. The API is a fake
// answered here: nothing outside is reached. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page.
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
const QUOTE_BOX = '#quote';
const INTRO = 'Hello! I walk the coast and would love your sofa for two nights.';

/** The fake API's state: the listing, the booking, what was sent, and the refusal the next command meets, if any. */
function world({ free = false, refuse = null, card = 'verified', cardRequired = true } = {}) {
  return {
    refuse,
    card,
    sent: [],
    listing: {
      id: 'l1',
      hostId: 'h1',
      organisationId: null,
      title: 'A sofa by the river',
      description: 'A sofa, a blanket, and the river.',
      language: 'fr',
      defaultLanguage: 'fr',
      city: 'Porto',
      country: 'PT',
      capacity: 1,
      bedrooms: null,
      beds: null,
      bathrooms: null,
      nightlyPrice: free ? null : 6000,
      free,
      freeMaxNights: free ? 3 : null,
      freeCardRequired: free && cardRequired,
      cleaningFee: 0,
      currency: 'EUR',
      cancellationPolicy: 'flexible',
      status: 'published',
      suspendedBy: null,
      minNights: 1,
      maxNights: 30,
      touristTax: 0,
      bookingMode: 'request',
      amenities: [],
      settings: [],
      houseRules: RULES,
      photos: [],
      visibility: 'listed',
      verified: false,
      verifiedAt: null,
      location: null,
    },
    booking: {
      id: 'b1',
      listingId: 'l1',
      travellerId: 't1',
      hostId: 'h1',
      checkIn: '2027-06-01',
      checkOut: '2027-06-03',
      guests: 1,
      children: 0,
      lines: [
        { label: 'Nights', for: 'host', amount: 0 },
        { label: 'Cleaning fee', for: 'host', amount: 0 },
        { label: 'Tourist tax', for: 'external', amount: 0 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ],
      nightlyPrices: [],
      total: 0,
      currency: 'EUR',
      cancellationPolicy: 'flexible',
      houseRules: RULES,
      introduction: INTRO,
      status: 'requested',
      expiresAt: '2027-05-02T10:00:00Z',
    },
  };
}

function answer(w, method, url, body) {
  const [path] = url.slice(API.length).split('?');
  const json = (status, data) => ({ status, data });
  const command = () => {
    w.sent.push({ method, path, body });
    return w.refuse ? json(422, { message: 'Refused', error: w.refuse }) : null;
  };
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/listings/mine') return json(200, [w.listing]);
  if (method === 'GET' && path === '/establishments/mine') return json(200, []);
  if (method === 'GET' && path === '/listing-settings') return json(200, []);
  if (method === 'GET' && path === '/listings/l1') return json(200, w.listing);
  if (method === 'GET' && path === '/listings/l1/reviews') return json(200, []);
  if (method === 'GET' && path === '/listings/l1/verification') return json(200, { status: 'none', documents: [] });
  if (method === 'GET' && path === '/hosts/h1/rating') return json(200, null);
  if (method === 'GET' && path === '/listings/l1/calendar') return json(200, []);
  if (method === 'GET' && path === '/listings/l1/price')
    return json(200, { ...w.booking, nights: 2, code: null, at: '2027-05-01T10:00:00Z' });
  if (method === 'GET' && path === '/accounts/me') return json(200, { id: 'h1', email: 'host@example.com' });
  if (method === 'GET' && path === '/bookings/b1') return json(200, w.booking);
  if (method === 'GET' && path === '/quotes/q1')
    return json(200, { ...w.booking, id: 'q1', nights: 2, validUntil: '2099-01-01T00:00:00Z' });
  if (method === 'POST' && path === '/quotes') return command() || json(200, { id: 'q1' });
  if (method === 'POST' && path === '/bookings') return command() || json(200, { id: 'b1' });
  if (method === 'GET' && path === '/travellers/me/card-check')
    return w.card ? json(200, { status: w.card, checkUrl: null, verifiedAt: null }) : json(404, { message: 'None' });
  if (method === 'POST' && path === '/travellers/me/card-check')
    return (
      command() || json(200, { status: 'started', checkUrl: 'https://provider.test/setup/cs_1', verifiedAt: null })
    );
  if (method === 'PUT' && path === '/listings/l1/free-hosting') {
    const no = command();
    if (no) return no;
    Object.assign(w.listing, { free: body.free, freeMaxNights: body.free ? body.maxNights : null });
    return json(200, { id: 'l1' });
  }
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in, with every outside request answered by the fake API or mocked. */
async function open(path, { w = world(), wait } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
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

for (const { prefix, lang, make, done, paid, paidDone } of [
  { prefix: '', lang: 'fr', make: 'Héberger gratuitement', done: 'L’annonce est gratuite.', paid: 'Revenir à un prix', paidDone: 'L’annonce a de nouveau un prix.' }, // prettier-ignore
  { prefix: '/en', lang: 'en', make: 'Host for free', done: 'The listing is free.', paid: 'Go back to a price', paidDone: 'The listing has a price again.' }, // prettier-ignore
]) {
  test(`${lang}: a host makes a listing free with its longest stay, then gives it a price again`, async () => {
    const { page, context, w, errors } = await open(`${prefix}/host/#l1`, { wait: '.free-tool details' });
    try {
      await page.click('.free-tool summary');
      await page.fill('.free-tool input[name=maxNights]', '5');
      await page.check('.free-tool input[name=cardRequired]');
      await page.click(`.free-tool button:has-text("${make}")`);
      await page.waitForSelector(`#alert:has-text("${done}")`);
      assert.deepEqual(w.sent.at(-1), {
        method: 'PUT',
        path: '/listings/l1/free-hosting',
        body: { free: true, maxNights: 5, cardRequired: true },
      });
      assert.match(await page.textContent('.free-tool'), /5/);
      assert.deepEqual(await axe(page, '.free-tool'), []);
      await shot(page, `free-host-${lang}`);

      await page.click(`.free-tool button:has-text("${paid}")`);
      await page.waitForSelector(`#alert:has-text("${paidDone}")`);
      assert.deepEqual(w.sent.at(-1), { method: 'PUT', path: '/listings/l1/free-hosting', body: { free: false } });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('a host’s refusal is told in the page’s words: a free stay is 1 to 14 nights', async () => {
  const { page, context, errors } = await open('/host/#l1', {
    w: world({ refuse: 'InvalidFreeStayLength' }),
    wait: '.free-tool details',
  });
  try {
    await page.click('.free-tool summary');
    await page.click('.free-tool button[type=submit]');
    await page.waitForSelector('#alert:has-text("1 à 14 nuits")');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

for (const { prefix, lang, free, label } of [
  { prefix: '', lang: 'fr', free: /Gratuit, 3 nuit\(s\) au plus/, label: 'Présentez-vous à l’hôte' },
  { prefix: '/en', lang: 'en', free: /Free, 3 night\(s\) at most/, label: 'Introduce yourself to the host' },
]) {
  test(`${lang}: a traveller reads a free listing as free, and asks for a stay with an introduction`, async () => {
    const { page, context, w, errors } = await open(`${prefix}/listing/?checkIn=2027-06-01&checkOut=2027-06-03#l1`, {
      w: world({ free: true }),
      wait: 'h1',
    });
    try {
      await page.waitForFunction(re => new RegExp(re).test(document.body.textContent), free.source);
      // The dates the address names are priced at once.
      await page.click('#ask-quote');
      await page.waitForSelector('#introduction');
      assert.equal((await page.textContent('label[for=introduction]')).trim(), label);
      await page.fill('#introduction', INTRO);
      await page.waitForSelector('#card-check p');
      assert.match(await page.textContent('#card-check'), lang === 'fr' ? /Carte vérifiée/ : /Card verified/);
      // The listing page's own headings are held elsewhere: here, the quote and the introduction this storm adds.
      assert.deepEqual(await axe(page, QUOTE_BOX), []);
      await shot(page, `free-listing-${lang}`);
      await Promise.all([page.waitForURL(/\/bookings\//), page.click('#book')]);
      assert.deepEqual(w.sent.at(-1), {
        method: 'POST',
        path: '/bookings',
        body: { quoteId: 'q1', introduction: INTRO, source: 'link' },
      });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('a traveller whose card is not verified is sent to the provider’s page, and back to the listing, never charged', async () => {
  const { page, context, w, errors } = await open('/listing/?checkIn=2027-06-01&checkOut=2027-06-03#l1', {
    w: world({ free: true, card: null }),
    wait: 'h1',
  });
  try {
    await page.click('#ask-quote');
    await page.waitForSelector('#verify-card');
    assert.match(await page.textContent('#card-check'), /rien n’est débité/);
    assert.deepEqual(await axe(page, QUOTE_BOX), []);
    await Promise.all([page.waitForURL(/provider\.test\/setup\/cs_1/), page.click('#verify-card')]);
    assert.deepEqual(w.sent.at(-1), {
      method: 'POST',
      path: '/travellers/me/card-check',
      body: { returnTo: '/listing/?checkIn=2027-06-01&checkOut=2027-06-03#l1' },
    });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a free listing whose host asks for no card asks the traveller for none', async () => {
  const { page, context, w, errors } = await open('/listing/?checkIn=2027-06-01&checkOut=2027-06-03#l1', {
    w: world({ free: true, card: null, cardRequired: false }),
    wait: 'h1',
  });
  try {
    await page.click('#ask-quote');
    await page.waitForSelector('#introduction');
    assert.equal(await page.$('#card-check'), null);
    await page.fill('#introduction', INTRO);
    await Promise.all([page.waitForURL(/\/bookings\//), page.click('#book')]);
    assert.equal(w.sent.at(-1).path, '/bookings');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the host reads the traveller’s introduction on the request, and a free stay as free', async () => {
  const { page, context, errors } = await open('/request/#b1', { w: world({ free: true }), wait: '#decision' });
  try {
    const text = await page.textContent('main');
    assert.match(text, /Le message du voyageur/);
    assert.ok(text.includes(INTRO));
    assert.match(text, /Gratuit/);
    assert.deepEqual(await axe(page), []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
