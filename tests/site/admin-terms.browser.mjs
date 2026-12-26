// The administrators' page for the terms of use (terms article 4.2), in a real browser (Chromium, through Playwright): the version
// in force and the next one announced; a version typed or loaded from a Markdown file, previewed as accounts read it, with every
// text escaped, the passages still in square brackets named, and published only once the administrator says yes; the domain's
// refusals told in the page's words — in both languages, with axe's WCAG 2.2 AA rules. The API is a fake answered here: nothing
// outside is reached. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page.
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

const DRAFT = `# Conditions d'utilisation d'Akoste

## Article 1 — Objet

Akoste met en relation des **hôtes** et des voyageurs.

## Article 26 — Médiation

Le médiateur est [nom du médiateur, adresse postale, site internet].

<script>window.ran = true</script>
`;

/** The fake API's state: the terms online, what was published, and the refusal the next publication meets. */
function world({ current = null, refuse = null } = {}) {
  return { current, refuse, sent: [] };
}

function answer(w, method, url, body) {
  const [path] = url.slice(API.length).split('?');
  const json = (status, data) => ({ status, data });
  if (method === 'GET' && path === '/conversations/unread') return json(200, { total: 0 });
  if (method === 'GET' && path === '/accounts/me')
    return json(200, { id: 'a1', email: 'admin@example.com', roles: ['traveller'], admin: true, emailVerified: true, language: 'fr' }); // prettier-ignore
  if (method === 'GET' && path === '/terms')
    return w.current ? json(200, w.current) : json(404, { message: 'No terms in force' });
  if (method === 'POST' && path === '/admin/terms') {
    w.sent.push(body);
    if (w.refuse) return json(422, { message: 'Refused', error: w.refuse });
    if (!w.current)
      w.current = { version: body.version, text: body.text, publishedAt: '2026-12-17T10:00:00Z', effectiveAt: '2026-12-17T10:00:00Z', upcoming: null }; // prettier-ignore
    else
      w.current.upcoming = {
        version: body.version,
        publishedAt: '2026-12-17T10:00:00Z',
        effectiveAt: '2027-01-15T00:00:00Z',
      };
    return json(200, null);
  }
  return json(404, { message: 'Not found' });
}

/** A page of a new context, signed in, with every outside request answered by the fake API or mocked; `dialogs` answers confirm(). */
async function open(path, { w = world(), dialogs = [] } = {}) {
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
  const asked = [];
  page.on('dialog', dialog => {
    asked.push(dialog.message());
    return dialogs.length && dialogs.shift() === false ? dialog.dismiss() : dialog.accept();
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  await page.waitForSelector('#current p:not(.muted), #current p.muted:not(:only-child)');
  return { page, context, errors, w, asked };
}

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

test('the first version is loaded from its file, previewed, named for what is left to fill in, and published on a yes', async () => {
  const { page, context, errors, w, asked } = await open('/admin/terms/');
  try {
    assert.match(await page.textContent('#current'), /Aucune version n'est encore publiée/);
    assert.match(await page.textContent('#effective-hint'), /dès sa publication/);
    await page.setInputFiles('#terms-file', { name: 'conditions-2026.1.fr.md', mimeType: 'text/markdown', buffer: Buffer.from(DRAFT) }); // prettier-ignore
    // The version is proposed from the file's name; the preview reads as accounts will read it, the script in it as text. The page
    // reads the file before it fills the version in: the test waits for it, as an administrator sees it appear.
    await page.waitForFunction(() => document.getElementById('terms-version').value !== '');
    assert.equal(await page.inputValue('#terms-version'), '2026.1');
    await page.waitForSelector('#preview h3, #preview h2');
    assert.match(await page.textContent('#preview'), /Article 1 — Objet/);
    assert.equal(await page.locator('#preview strong', { hasText: 'hôtes' }).count(), 1);
    assert.equal(await page.locator('#preview script').count(), 0);
    assert.equal(await page.evaluate(() => window.ran), undefined);
    assert.match(await page.textContent('#placeholders'), /\[nom du médiateur, adresse postale, site internet\]/);
    assert.deepEqual(await axe(page, 'main'), []);
    await shot(page, 'admin-terms-fr');

    await page.click('#publish');
    await page.waitForSelector('#alert:has-text("La version 2026.1 est publiée.")');
    assert.equal(asked.length, 2, 'asked about the passages left, then about publishing');
    assert.match(asked[1], /Publier la version 2026\.1/);
    assert.deepEqual(w.sent, [{ version: '2026.1', text: DRAFT }]);
    await page.waitForSelector('#current:has-text("Version 2026.1, en vigueur depuis")');
    assert.equal(await page.inputValue('#terms-version'), '');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('an administrator who says no to publishing sends nothing', async () => {
  const { page, context, w, asked } = await open('/admin/terms/', { dialogs: [false] });
  try {
    await page.fill('#terms-version', '2026.1');
    await page.fill('#terms-body', '# Conditions\n\n## Article 1\n\nTexte.');
    await page.click('#publish');
    await page.waitForTimeout(300);
    assert.equal(asked.length, 1);
    assert.deepEqual(w.sent, []);
  } finally {
    await context.close();
  }
});

test('a later version takes the date it is given, and a notice too short is told in the page’s words', async () => {
  const current = { version: '2026.1', text: '# C', publishedAt: '2026-12-01T00:00:00Z', effectiveAt: '2026-12-01T00:00:00Z', upcoming: null }; // prettier-ignore
  const { page, context, errors, w } = await open('/admin/terms/', {
    w: world({ current, refuse: 'TermsNoticeTooShort' }),
  });
  try {
    assert.match(await page.textContent('#current'), /Version 2026\.1, en vigueur depuis le 1 décembre 2026/);
    assert.match(await page.textContent('#current'), /Aucune nouvelle version annoncée/);
    assert.match(await page.textContent('#effective-hint'), /quinze jours/);
    assert.ok(await page.getAttribute('#terms-effective', 'min'));
    await page.fill('#terms-version', '2027.1');
    await page.fill('#terms-effective', '2027-01-15');
    await page.fill('#terms-body', '# Conditions\n\n## Article 1\n\nTexte.');
    await page.click('#publish');
    await page.waitForSelector('#alert:has-text("au moins quinze jours")');
    assert.deepEqual(w.sent.at(-1), {
      version: '2027.1',
      text: '# Conditions\n\n## Article 1\n\nTexte.',
      effectiveAt: '2027-01-15',
    });

    w.refuse = null;
    await page.click('#publish');
    await page.waitForSelector('#alert:has-text("La version 2027.1 est publiée.")');
    await page.waitForSelector('#current:has-text("Version 2027.1 annoncée")');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('en: the page reads in English, and is reached from the administration', async () => {
  const { page, context, errors } = await open('/en/admin/terms/');
  try {
    assert.match(await page.textContent('h1'), /Terms of use/);
    assert.match(await page.textContent('#current'), /No version is published yet/);
    await page.fill('#terms-body', '# Terms\n\n## Article 1 — Purpose\n\nText.');
    await page.click('#preview-box summary');
    assert.match(await page.textContent('#preview'), /Article 1 — Purpose/);
    assert.deepEqual(await axe(page, 'main'), []);
    await shot(page, 'admin-terms-en');
    await page.goto(`${origin}/en/admin/verifications/`);
    assert.equal(await page.getAttribute('a[href="../terms/"]', 'href'), '../terms/');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
