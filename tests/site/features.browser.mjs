// The feature reservations on the site (the feature-reservations storm, ADR 223), in a real browser (Chromium, through Playwright):
// the public page lists the features reserved now and the day each opens to everyone, never who funded it, and, signed in, the
// account's own reservations under #mine; the administrators' page shows each reservable feature as it stands and sends each
// decision — reserve to an account found by its email and an organisation, take a beneficiary out, open to everyone — showing a
// refusal by its name in plain words; both languages, with axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing outside
// is reached. `yarn test:web`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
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

/** A calendar day `days` days from today, on this machine. */
const inDays = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** The fake API's state: the reservable features, the accounts an administrator finds, and what the page sent. */
function world({ admin = true } = {}) {
  return {
    admin,
    sent: [],
    features: [
      {
        feature: 'group-quotes',
        description: 'Quotes for groups',
        state: 'reserved',
        until: '2027-03-04T00:00:00.000Z',
        beneficiaries: [
          { kind: 'organisation', id: 'org-1' },
          { kind: 'account', id: 'acc-1' },
        ],
        openedAt: null,
        digest: 'd1',
      },
      {
        feature: 'night-desk',
        description: 'A night desk for arrivals',
        state: 'unreserved',
        until: null,
        beneficiaries: [],
        openedAt: null,
        digest: 'd2',
      },
      {
        feature: 'early-bird',
        description: 'Early bird prices',
        state: 'open',
        until: null,
        beneficiaries: [],
        openedAt: '2026-11-02T10:00:00.000Z',
        digest: 'd3',
      },
    ],
    accounts: [
      { id: 'acc-1', email: 'marie@example.com' },
      { id: 'acc-2', email: 'joao@example.com' },
    ],
    mine: [
      {
        feature: 'group-quotes',
        description: 'Quotes for groups',
        until: '2027-03-04T00:00:00.000Z',
        beneficiaries: [{ kind: 'organisation', id: 'org-1' }],
      },
    ],
    organisations: [{ id: 'org-1', name: 'Azul Tours' }],
  };
}

const decision = f => ({ feature: f.feature, state: f.state, until: f.until, beneficiaries: f.beneficiaries });

function answer(w, method, url, body, signedIn) {
  const json = (status, data) => ({ status, data });
  const { pathname, searchParams } = new URL(url);
  const path = decodeURIComponent(pathname.replace(/^\/v1/, ''));
  if (method === 'GET' && path === '/features/reserved')
    return json(
      200,
      w.features.filter(f => f.state === 'reserved').map(f => ({ feature: f.feature, description: f.description, until: f.until })),
    ); // prettier-ignore
  if (path === '/features/mine')
    return signedIn ? json(200, w.mine) : json(401, { message: 'Authentication required' });
  if (method === 'GET' && path === '/organisations/mine') return json(200, w.organisations);
  if (path.startsWith('/admin/') && !w.admin)
    return json(403, { error: 'NotAllowed', message: 'Not an administrator' });
  if (method === 'GET' && path === '/admin/features') return json(200, w.features);
  if (method === 'GET' && path === '/admin/accounts') {
    const found = w.accounts.find(a => a.email === searchParams.get('email'));
    return found ? json(200, found) : json(404, { error: 'AccountNotFound', message: 'No account' });
  }
  const one = path.match(/^\/admin\/accounts\/([^/]+)$/);
  if (method === 'GET' && one) {
    const found = w.accounts.find(a => a.id === one[1]);
    return found ? json(200, found) : json(404, { error: 'AccountNotFound', message: 'No account' });
  }
  const decided = path.match(/^\/admin\/features\/([^/]+)\/(reserve|beneficiaries|extend|open)$/);
  const removed = path.match(/^\/admin\/features\/([^/]+)\/beneficiaries\/([^/]+)\/remove$/);
  if (method === 'POST' && (decided || removed)) {
    w.sent.push({ path, body });
    const f = w.features.find(x => x.feature === (decided || removed)[1]);
    if (removed) {
      f.beneficiaries = f.beneficiaries.filter(b => `${b.kind}:${b.id}` !== removed[2]);
      return json(200, decision(f));
    }
    if (decided[2] === 'reserve') {
      if (body.beneficiaries.some(b => b.id === 'nobody'))
        return json(422, { error: 'UnknownBeneficiary', message: 'Accounts knows no such beneficiary' });
      Object.assign(f, { state: 'reserved', until: `${body.until}T00:00:00.000Z`, beneficiaries: body.beneficiaries });
      return json(200, decision(f));
    }
    if (decided[2] === 'open') {
      Object.assign(f, { state: 'open', until: null, beneficiaries: [], openedAt: new Date().toISOString() });
      return json(200, decision(f));
    }
  }
  return json(404, { message: 'Not found' });
}

/** A page of the site, signed in or not, with every outside request answered by the fake API or mocked. */
async function open(path, { w = world(), wait, signedIn = true } = {}) {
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
      const authorised = !!request.headers().authorization;
      const { status, data } = answer(w, request.method(), url, body, authorised);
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
  if (signedIn)
    await context.addInitScript(() => {
      if (location.protocol === 'http:') localStorage.setItem('akoste.token', 'a-token');
    });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  if (wait) await page.waitForSelector(wait);
  return { page, context, errors, w };
}

/** axe's findings on the page. */
async function axe(page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  });
}

/** A text with its spaces as plain spaces: French keeps a narrow no-break space before its colons. */
const plain = text => text.replace(/\s+/g, ' ').trim();

const WORDS = {
  fr: {
    opens: 'Ouverte à tous le 4 mars 2027',
    mine: 'Réservée à : votre organisation Azul Tours',
    reserved: /Réservée jusqu'au 4 mars 2027/,
    open: /Ouverte à tous depuis le 2 novembre 2026/,
    never: 'Ouverte à tous (jamais réservée)',
    unknownBeneficiary: "Aucun compte ni aucune organisation n'a cet identifiant.",
    noAccount: "Aucun compte n'a l'adresse nobody@example.com.",
    notAdmin: "Votre compte n'est pas administrateur.",
    footer: 'Fonctionnalités réservées',
    typed: day => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`,
  },
  en: {
    opens: 'Opens to everyone on 4 March 2027',
    mine: 'Reserved to: your organisation Azul Tours',
    reserved: /Reserved until 4 March 2027/,
    open: /Open to everyone since 2 November 2026/,
    never: 'Open to everyone (never reserved)',
    unknownBeneficiary: 'No account or organisation has that id.',
    noAccount: 'No account has the address nobody@example.com.',
    notAdmin: 'Your account is not an administrator.',
    footer: 'Reserved features',
    typed: day => day,
  },
};

for (const [lang, prefix] of [
  ['fr', ''],
  ['en', '/en'],
]) {
  const words = WORDS[lang];

  test(`${lang}: the public page lists the features reserved now and the day each opens, never who funded it`, async () => {
    const { page, context, errors } = await open(`${prefix}/features/`, {
      signedIn: false,
      wait: '#reserved .feature-item',
    });
    try {
      assert.deepEqual(await page.locator('#reserved .feature-item h3').allTextContents(), ['Quotes for groups']);
      assert.equal(plain(await page.locator('#reserved .feature-item p').textContent()), words.opens);
      assert.doesNotMatch(await page.locator('main').textContent(), /org-1|acc-1|marie|Azul/);
      assert.equal(await page.locator('#mine').isHidden(), true);
      // The footer of every page leads to it.
      assert.equal(await page.locator('.site-foot a', { hasText: words.footer }).count(), 1);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${lang}: signed in, the page says which reservations are the account's own, under #mine`, async () => {
    const { page, context, errors } = await open(`${prefix}/features/#mine`, { wait: '#mine-list .feature-item' });
    try {
      assert.equal(await page.locator('#mine').isVisible(), true);
      assert.equal(plain(await page.locator('#mine-list .feature-item .muted').textContent()), words.mine);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${lang}: the administrators' page shows each feature as it stands, and reserves one to an account and an organisation`, async () => {
    const { page, context, errors, w } = await open(`${prefix}/admin/features/`, { wait: '.feature-item' });
    try {
      const card = name => page.locator(`.feature-item[data-feature="${name}"]`);
      assert.match(await card('group-quotes').locator('.feature-state').textContent(), words.reserved);
      // A beneficiary account reads as its email.
      assert.match(await card('group-quotes').locator('.beneficiaries').textContent(), /marie@example\.com/);
      assert.match(await card('early-bird').locator('.feature-state').textContent(), words.open);
      assert.equal((await card('early-bird').locator('form').count()), 0); // prettier-ignore
      assert.equal(plain(await card('night-desk').locator('.feature-state').textContent()), words.never);
      assert.deepEqual(await axe(page), []);

      // A refusal is shown by its name, in plain words: an email no account has, then a beneficiary the domain does not know.
      const night = card('night-desk');
      await night.locator('details[class="report"] summary').first().click();
      const until = inDays(90);
      await night.locator('textarea[name="accounts"]').fill('nobody@example.com');
      await night.locator('input[name="until"]').fill(words.typed(until));
      await night.locator('form[data-act="reserve"] button[type="submit"]').click();
      await page.locator('#alert:not([hidden])').waitFor();
      assert.equal(plain(await page.locator('#alert').textContent()), words.noAccount);
      assert.equal(w.sent.length, 0);

      await night.locator('textarea[name="accounts"]').fill('joao@example.com');
      await night.locator('textarea[name="organisations"]').fill('nobody');
      await night.locator('form[data-act="reserve"] button[type="submit"]').click();
      await page.waitForFunction(() => /\S/.test(document.getElementById('alert').textContent) && !document.getElementById('alert').hidden); // prettier-ignore
      await page.waitForFunction(expected => document.getElementById('alert').textContent.replace(/\s+/g, ' ').trim() === expected, words.unknownBeneficiary); // prettier-ignore

      await night.locator('textarea[name="organisations"]').fill('org-2');
      await night.locator('form[data-act="reserve"] button[type="submit"]').click();
      await page.locator('#alert.ok').waitFor();
      assert.deepEqual(w.sent.at(-1), {
        path: '/admin/features/night-desk/reserve',
        body: {
          beneficiaries: [
            { kind: 'account', id: 'acc-2' },
            { kind: 'organisation', id: 'org-2' },
          ],
          until,
        },
      });
      await page.waitForFunction(() =>
        /\d/.test(document.querySelector('.feature-item[data-feature="night-desk"] .feature-state')?.textContent || '') &&
        !!document.querySelector('.feature-item[data-feature="night-desk"] .beneficiaries'),
      ); // prettier-ignore
      assert.match(await card('night-desk').locator('.beneficiaries').textContent(), /joao@example\.com/);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${lang}: an administrator takes a beneficiary out and opens a feature to everyone`, async () => {
    const { page, context, errors, w } = await open(`${prefix}/admin/features/`, { wait: '.feature-item' });
    try {
      const reserved = page.locator('.feature-item[data-feature="group-quotes"]');
      await reserved.locator('[data-remove="account:acc-1"]').click();
      await page.locator('#alert.ok').waitFor();
      assert.equal(w.sent.at(-1).path, '/admin/features/group-quotes/beneficiaries/account:acc-1/remove');
      await page.waitForFunction(() => !document.querySelector('[data-remove="account:acc-1"]'));

      const again = page.locator('.feature-item[data-feature="group-quotes"]');
      await again.locator('details:has(form[data-act="open"]) summary').click();
      await again.locator('form[data-act="open"] button[type="submit"]').click();
      await page.waitForFunction(() =>
        !document.querySelector('.feature-item[data-feature="group-quotes"] form'),
      ); // prettier-ignore
      assert.equal(w.sent.at(-1).path, '/admin/features/group-quotes/open');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${lang}: an account that is not an administrator is told so`, async () => {
    const { page, context, errors } = await open(`${prefix}/admin/features/`, {
      w: world({ admin: false }),
      wait: '#features .alert.error',
    });
    try {
      assert.equal(plain(await page.locator('#features .alert.error').textContent()), words.notAdmin);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
