// The terms on the site (terms, articles 3.1 and 4.2), in a real browser (Chromium, through Playwright): the terms page shows the
// version in force and, announced before it takes effect, the next one with its date and its text; the sign-up form sends nothing
// until the person declares being eighteen or older and accepting the terms; the account page asks the same declaration to accept the
// version in force, and offers the next one in advance. In both languages, with axe's WCAG 2.2 AA rules. The API is a fake answered
// here: nothing outside is reached. `yarn test:web`.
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

/** The next version's text, written as an administrator publishes it: a title, articles, wrapped lines, bold words, a table. */
const NEXT_TEXT = [
  '# Conditions de 2027',
  '',
  '## 1. Qui édite Akoste',
  '',
  '1.1. Akoste est édité par **EXOSTIC**, dont le siège',
  'est en France. <script>alert(1)</script>',
  '',
  '## 2. Annulation',
  '',
  '| Politique | Remboursement |',
  '| --- | --- |',
  '| Flexible | en entier |',
].join('\n');

/** The version in force, and the next one announced: it takes effect on 1 January 2027. */
const TERMS = {
  version: '2026.1',
  text: 'Les conditions de 2026.',
  publishedAt: '2026-11-01T10:00:00.000Z',
  effectiveAt: '2026-11-01T10:00:00.000Z',
  upcoming: { version: '2027.1', effectiveAt: '2027-01-01T00:00:00.000Z', publishedAt: '2026-12-01T10:00:00.000Z' },
};

/** The fake API: the terms, the account, and what a command was sent; anything else is not found. */
function answer(w, method, url, body) {
  const path = url.slice(API.length);
  if (method === 'GET' && path === '/terms') return { status: 200, data: TERMS };
  if (method === 'GET' && path === '/terms/2027.1')
    return { status: 200, data: { ...TERMS.upcoming, text: NEXT_TEXT } };
  if (method === 'GET' && path === '/accounts/me')
    return {
      status: 200,
      data: {
        id: 'a1',
        email: 'person@example.com',
        roles: ['traveller'],
        emailVerified: true,
        language: 'fr',
        termsAccepted: w.accepted,
      },
    };
  if (method === 'POST' && (path === '/accounts' || path === '/accounts/me/terms/accept')) {
    w.sent.push({ path, body });
    return { status: 202, data: { operationId: `op-${w.sent.length}` } };
  }
  if (method === 'GET' && path.startsWith('/operations/')) {
    const last = w.sent[w.sent.length - 1];
    if (last && last.path === '/accounts/me/terms/accept') w.accepted = last.body.version;
    return { status: 200, data: { id: path.slice('/operations/'.length), status: 'SUCCESS', result: 'a1' } };
  }
  return { status: 404, data: { error: 'NotFound' } };
}

async function open(path, { signedIn = false } = {}) {
  const w = { sent: [], accepted: null };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (signedIn) await context.addInitScript(() => localStorage.setItem('akoste.token', 'a-token'));
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const body = request.postData() ? JSON.parse(request.postData()) : undefined;
      const { status, data } = answer(w, request.method(), url, body);
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(data),
      });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>mocked</title>' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  return { page, context, errors, w };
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

const PAGES = [
  {
    lang: 'fr',
    root: '',
    inForce: 'En vigueur depuis le 1 novembre 2026 · version 2026.1',
    next: "Une nouvelle version, 2027.1, s'appliquera le 1 janvier 2027. Publiée le 1 décembre 2026.",
    adult: "J'ai 18 ans ou plus et j'accepte les conditions d'utilisation",
    notAdult: /Akoste est réservé aux personnes de 18 ans ou plus/,
    accept: "J'ai 18 ans ou plus et j'accepte les conditions d'utilisation (version 2026.1)",
    acceptNext: "J'ai 18 ans ou plus et j'accepte les conditions d'utilisation (version 2027.1)",
    nextLine: /Une nouvelle version, 2027\.1, s'appliquera le 1 janvier 2027/,
  },
  {
    lang: 'en',
    root: '/en',
    inForce: 'In force since 1 November 2026 · version 2026.1',
    next: 'A new version, 2027.1, takes effect on 1 January 2027. Published on 1 December 2026.',
    adult: 'I am 18 or older and accept the terms of use',
    notAdult: /Akoste is for people aged 18 or older/,
    accept: 'I am 18 or older and accept the terms of use (version 2026.1)',
    acceptNext: 'I am 18 or older and accept the terms of use (version 2027.1)',
    nextLine: /A new version, 2027\.1, takes effect on 1 January 2027/,
  },
];

for (const t of PAGES) {
  test(`${t.root}/terms/ shows the version in force and the next one, with its date and its text`, async () => {
    const { page, context, errors } = await open(`${t.root}/terms/`);
    try {
      await page.waitForSelector('#terms-upcoming-text:not([hidden])');
      assert.equal(await page.locator('#terms-meta').textContent(), t.inForce);
      assert.equal(await page.locator('#terms-text').textContent(), 'Les conditions de 2026.');
      assert.equal(await page.locator('#terms-upcoming-meta').textContent(), t.next);
      // The text is read as it is written: its articles listed, its lines joined, its bold words bold, its table a table, and markup
      // in it only words.
      const next = page.locator('#terms-upcoming-text');
      assert.equal(await next.locator('h3.terms-title').textContent(), 'Conditions de 2027');
      assert.deepEqual(await next.locator('.terms-contents a').allTextContents(), [
        '1. Qui édite Akoste',
        '2. Annulation',
      ]);
      assert.equal(await next.locator('.terms-contents a').first().getAttribute('href'), '#next-article-1');
      assert.equal(
        await next.locator('p').first().textContent(),
        '1.1. Akoste est édité par EXOSTIC, dont le siège est en France. <script>alert(1)</script>',
      );
      assert.equal(await next.locator('strong').textContent(), 'EXOSTIC');
      assert.deepEqual(await next.locator('td').allTextContents(), ['Flexible', 'en entier']);
      assert.equal(await next.locator('script').count(), 0);
      assert.doesNotMatch(await next.textContent(), /\*\*|#|\| ---/);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${t.root}/signup/ sends nothing until the person declares being 18 or older and accepting the terms`, async () => {
    const { page, context, errors, w } = await open(`${t.root}/signup/`);
    try {
      assert.equal((await page.locator('label:has(#adult)').textContent()).trim(), t.adult);
      await page.fill('#email', 'person@example.com');
      await page.fill('#password', 'a-long-password');
      await page.fill('#confirm', 'a-long-password');
      await page.click('#submit');
      await page.waitForSelector('#alert:not([hidden])');
      assert.match(await page.locator('#alert').textContent(), t.notAdult);
      assert.equal(w.sent.length, 0);

      await page.check('#adult');
      await page.click('#submit');
      await page.waitForFunction(() => !document.getElementById('submit').disabled);
      await page.waitForTimeout(100);
      assert.equal(w.sent[0].path, '/accounts');
      assert.equal('adult' in w.sent[0].body, false);
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test(`${t.root}/account/ asks the declaration to accept the version in force, then offers the next one in advance`, async () => {
    const { page, context, errors, w } = await open(`${t.root}/account/`, { signedIn: true });
    try {
      await page.waitForSelector('#terms-accept:not([hidden])');
      assert.equal(await page.locator('#terms-accept').textContent(), t.accept);
      assert.match(await page.locator('#terms-next').textContent(), t.nextLine);

      await page.click('#terms-accept');
      await page.waitForSelector('#terms-accept', { state: 'hidden' });
      assert.deepEqual(w.sent[0], { path: '/accounts/me/terms/accept', body: { version: '2026.1' } });
      assert.equal(await page.locator('#terms-accept-next').textContent(), t.acceptNext);

      await page.click('#terms-accept-next');
      await page.waitForSelector('#terms-accept-next', { state: 'hidden' });
      assert.deepEqual(w.sent[1], { path: '/accounts/me/terms/accept', body: { version: '2027.1' } });
      assert.deepEqual(await axe(page), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
