// My payouts (the payouts-page storm, ADR 148), in a real browser (Chromium, through Playwright): the page in both languages, on a
// phone and on a desktop, in the light and the dark scheme — a host with no account opens it on the button, and Stripe's onboarding
// is shown in the page; an enabled account shows Stripe's management components, the schedule saved, and Akoste's payouts; a
// provider with no components gives its onboarding link; a refusal in the page's words; an account that is not a host told so — with
// axe's WCAG 2.2 AA rules. The API and Stripe's Connect.js are fakes answered here: nothing outside is reached.
// `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page and scheme.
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

// Stripe's Connect.js, as the page uses it: `StripeConnect.init()` answers an instance whose `create(name)` gives an element,
// here a plain one that says its name and the secret it was opened with.
const CONNECT_JS = `
window.StripeConnect = {
  init(options) {
    window.__connect = { options, created: [] };
    return {
      create(name) {
        const element = document.createElement('div');
        element.className = 'fake-stripe';
        element.dataset.component = name;
        element.textContent = 'Stripe ' + name;
        element.setOnExit = callback => (element.onExit = callback);
        window.__connect.created.push(name);
        options.fetchClientSecret().then(secret => (element.dataset.secret = secret));
        return element;
      },
    };
  },
};`;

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

/** The fake API's state: the host's account, the session the provider gives, the schedule, the payouts, and what was sent. */
function world({ account = null, session = 'embedded', host = true, sessionError = null, debts = [] } = {}) {
  return {
    account,
    debts,
    session,
    host,
    sessionError,
    sessions: 0,
    sent: [],
    schedule: { schedule: 'daily', weekday: null },
  };
}

function answer(w, method, url, body) {
  const [path] = url.slice(API.length).split('?');
  const json = (status, data) => ({ status, data });
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (!w.host && path.startsWith('/hosts/me/')) return json(403, { message: 'Not a host', error: 'NotAHost' });
  if (method === 'GET' && path === '/hosts/me/payout-account')
    return w.account ? json(200, w.account) : json(404, { message: 'none', error: 'NotFound' });
  if (method === 'POST' && path === '/hosts/me/payout-account') {
    w.sent.push({ method, path });
    w.account = { id: 'pa1', status: 'pending', onboardingUrl: 'https://connect.stripe.com/setup/e/acct_1' };
    return json(202, { operationId: 'op-open' });
  }
  if (method === 'GET' && path === '/hosts/me/payout-account/session') {
    w.sessions += 1;
    if (w.sessionError) return json(400, { message: 'Refused', error: w.sessionError });
    if (w.session === 'link') return json(200, { kind: 'link', url: 'https://provider.test/onboard/acct_1' });
    return json(200, {
      kind: 'embedded',
      publishableKey: 'pk_test_1',
      clientSecret: `accs_secret_${w.sessions}`,
      expiresAt: '2026-12-11T22:00:00.000Z',
      components: ['account_onboarding', 'account_management', 'payouts', 'notification_banner'],
    });
  }
  if (method === 'GET' && path === '/hosts/me/payout-schedule') return json(200, w.schedule);
  if (method === 'PUT' && path === '/hosts/me/payout-schedule') {
    w.sent.push({ method, path, body });
    w.schedule = body;
    return json(202, { operationId: 'op-schedule' });
  }
  if (method === 'GET' && path === '/hosts/me/payouts')
    return json(200, {
      items: [
        {
          id: 'po1',
          bookingIds: ['21391337-188d-49ee'],
          amount: 169,
          deducted: w.debts.length ? 3000 : 0,
          currency: 'EUR',
          status: 'paid',
          at: '2026-12-18T16:00:00Z',
        },
      ],
      debts: w.debts,
    });
  if (method === 'GET' && path.startsWith('/operations/')) return json(200, { status: 'SUCCESS', result: {} });
  return json(404, { message: 'Not found' });
}

async function open(path, { device = DESKTOP, colorScheme = 'light', w = world(), wait } = {}) {
  const context = await browser.newContext({ ...device, colorScheme });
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
        body: data === undefined || data === null ? '' : JSON.stringify(data),
      });
    }
    if (url.startsWith('https://connect-js.stripe.com/'))
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: CONNECT_JS });
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
  const page = await context.newPage();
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

const PAGES = [
  { path: '/host/payouts/', lang: 'fr', h1: 'Mes reversements', open: 'Recevoir mes reversements', paid: /1,69\s€/ },
  { path: '/en/host/payouts/', lang: 'en', h1: 'My payouts', open: 'Receive my payouts', paid: /€1\.69/ },
];

for (const { path, lang, h1, paid } of PAGES) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${path} on a ${deviceName}, ${colorScheme}: an enabled account, Stripe's management, the schedule and the payouts; fits, passes axe`, async () => {
        const w = world({ account: { id: 'pa1', status: 'enabled', onboardingUrl: 'x' } });
        const { page, context, response, errors } = await open(path, {
          device,
          colorScheme,
          w,
          wait: '#payouts tbody tr',
        });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('h1')).trim(), h1);
          await page.waitForSelector('.fake-stripe[data-component="payouts"]');
          // Enabled: the notices, the account's management and its transfers to the bank; never the onboarding again.
          assert.deepEqual(await page.locator('.fake-stripe').evaluateAll(els => els.map(e => e.dataset.component)), [
            'notification-banner',
            'account-management',
            'payouts',
          ]);
          assert.equal(await page.evaluate(() => window.__connect.options.publishableKey), 'pk_test_1');
          // Stripe's components are drawn in the scheme's own colours, on the page's background and not in a card: light text
          // on the dark page, dark text on the light one; in the site's typefaces, with the cards' corners.
          const { variables, own, fonts, card } = await page.evaluate(() => {
            const css = getComputedStyle(document.documentElement);
            const read = name => css.getPropertyValue(name).trim();
            const part = getComputedStyle(document.querySelector('.provider-part'));
            return {
              variables: window.__connect.options.appearance.variables,
              own: [read('--bg'), read('--ink'), read('--muted')],
              fonts: window.__connect.options.fonts,
              card: [part.borderTopWidth, part.backgroundColor, part.paddingLeft],
            };
          });
          assert.deepEqual(fonts, [{ cssSrc: `${origin}/fonts/fonts.css` }]);
          assert.deepEqual(card, ['0px', 'rgba(0, 0, 0, 0)', '0px']);
          assert.match(variables.fontFamily, /^Inter,/);
          assert.equal(variables.borderRadius, '14px');
          assert.deepEqual([variables.colorBackground, variables.colorText, variables.colorSecondaryText], own);
          const lightness = hex =>
            parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
          assert.equal(lightness(variables.colorText) > lightness(variables.colorBackground), colorScheme === 'dark');
          // On a phone, Stripe's components a size smaller; on a desktop, Stripe's own sizes.
          assert.deepEqual(
            [variables.fontSizeBase, variables.buttonLabelFontSize, variables.spacingUnit],
            deviceName === 'phone' ? ['14px', '13px', '6px'] : [undefined, undefined, undefined],
          );
          assert.match(await page.locator('#payouts tbody').textContent(), paid);
          await fits(page);
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          await shot(page, `payouts-${lang}-${deviceName}-${colorScheme}`);
        } finally {
          await context.close();
        }
      });
    }
  }
}

test('a host with no account opens it on the button, and Stripe’s onboarding is shown in the page with a session of its own', async () => {
  const w = world();
  const { page, context, errors } = await open('/host/payouts/', { w, wait: '#open' });
  try {
    // Nothing is opened at the provider until the host asks.
    assert.deepEqual(w.sent, []);
    await page.click('#open');
    await page.waitForSelector('.fake-stripe[data-component="account-onboarding"]');
    assert.deepEqual(w.sent, [{ method: 'POST', path: '/hosts/me/payout-account' }]);
    assert.match(await page.textContent('#account'), /à compléter/);
    // The first secret the page read serves the component once; a later one is a new session.
    await page.waitForSelector('.fake-stripe[data-secret]');
    assert.equal(await page.getAttribute('.fake-stripe', 'data-secret'), 'accs_secret_1');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the schedule is saved weekly on a day, and the day is asked only for a weekly schedule', async () => {
  const w = world({ account: { id: 'pa1', status: 'enabled', onboardingUrl: 'x' }, session: 'link' });
  const { page, context } = await open('/en/host/payouts/', { w, wait: '#schedule-form' });
  try {
    assert.equal(await page.isDisabled('select[name=weekday]'), true);
    await page.check('input[value=weekly]');
    assert.equal(await page.isDisabled('select[name=weekday]'), false);
    await page.selectOption('select[name=weekday]', 'friday');
    await page.click('#schedule-form button');
    await page.waitForSelector('#alert.success');
    assert.deepEqual(w.sent.at(-1), {
      method: 'PUT',
      path: '/hosts/me/payout-schedule',
      body: { schedule: 'weekly', weekday: 'friday' },
    });
    // The provider has no components: an enabled account has nothing to complete, and no link is shown.
    assert.equal(await page.locator('#provider a').count(), 0);
  } finally {
    await context.close();
  }
});

test('what the host owes Akoste is said in a line, with its movements, and what each payout deducted (ADR 161)', async () => {
  const debts = [
    {
      currency: 'EUR',
      owed: 4500,
      movements: [
        { kind: 'deducted', amount: 3000, bookingId: null, payoutId: 'po1', at: '2026-12-18T16:00:00Z' },
        {
          kind: 'incurred',
          amount: 7500,
          bookingId: '9f1c2b3a-0000-4000',
          payoutId: 'po0',
          at: '2026-12-10T09:00:00Z',
        },
      ],
    },
  ];
  const w = world({ account: { id: 'pa1', status: 'enabled', onboardingUrl: 'x' }, session: 'link', debts });
  for (const [path, owed, deducted] of [
    ['/host/payouts/', /Vous devez 45,00\s€/, /30,00\s€ retenus pour ce que vous devez/],
    ['/en/host/payouts/', /You owe €45\.00/, /€30\.00 kept for what you owe/],
  ]) {
    const { page, context, errors } = await open(path, { w, wait: '#debts' });
    try {
      assert.match(await page.textContent('#debts'), owed);
      assert.equal(await page.locator('#debts li').count(), 2);
      assert.match(await page.textContent('#payouts tbody'), deducted);
      await fits(page);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
  // Nothing owed: no line.
  const none = world({ account: { id: 'pa1', status: 'enabled', onboardingUrl: 'x' }, session: 'link' });
  const { page, context } = await open('/en/host/payouts/', { w: none, wait: '#payouts tbody tr' });
  try {
    assert.equal(await page.locator('#debts').count(), 0);
  } finally {
    await context.close();
  }
});

test("a pending account with a provider that has no components is given the provider's onboarding link", async () => {
  const w = world({ account: { id: 'pa1', status: 'pending', onboardingUrl: 'x' }, session: 'link' });
  const { page, context } = await open('/host/payouts/', { w, wait: '#provider a' });
  try {
    assert.equal(await page.getAttribute('#provider a', 'href'), 'https://provider.test/onboard/acct_1');
  } finally {
    await context.close();
  }
});

test('a refusal is said in the page’s words, and an account that is not a host is told so', async () => {
  const refused = await open('/host/payouts/', {
    w: world({
      account: { id: 'pa1', status: 'pending', onboardingUrl: 'x' },
      sessionError: 'PaymentProviderUnavailable',
    }),
    wait: '#provider .alert',
  });
  try {
    assert.match(await refused.page.textContent('#provider'), /prestataire de paiement ne répond pas/);
  } finally {
    await refused.context.close();
  }
  const traveller = await open('/en/host/payouts/', { w: world({ host: false }), wait: '#account .empty' });
  try {
    assert.match(await traveller.page.textContent('#account'), /does not have the host role/);
  } finally {
    await traveller.context.close();
  }
});
