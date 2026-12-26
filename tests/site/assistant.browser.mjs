// The assistant's pages, for hosts and for travellers, in a real browser (Chromium, through Playwright): in both languages, on a
// phone and on a desktop, in the light and the dark scheme — what the assistant does, the phrases to copy, what waits for the
// person's approval, how to connect it; a phrase and the MCP address copied in one click; every link of the page reaching a page
// of the site — with axe's WCAG 2.2 AA rules. Nothing outside is reached.
// `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page and scheme.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, access } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
// The web client as `yarn web:build` writes it (web/dist); SITE_ROOT, another build of it.
const SITE = join(process.cwd(), process.env.SITE_ROOT || 'web/dist');
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.SCREENSHOTS || '';
const MCP = 'https://api.akoste.exostic.com/mcp';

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

async function open(path, { device = DESKTOP, colorScheme = 'light' } = {}) {
  const context = await browser.newContext({ ...device, colorScheme });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await context.route(
    url => !url.href.startsWith(origin),
    route => route.abort(),
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  return { page, context, errors };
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
  {
    path: '/assistant/hosts/',
    lang: 'fr',
    h1: 'Gérez votre location en parlant à votre assistant',
    approvals: [
      'Publier une annonce',
      'Accepter une demande de réservation',
      'Rembourser',
      'Changer vos coordonnées bancaires',
    ],
    phrase: 'Montre mon tableau de bord',
    other: '/en/assistant/hosts/',
    sibling: '/assistant/travellers/',
    copied: 'Copiée',
  },
  {
    path: '/en/assistant/hosts/',
    lang: 'en',
    h1: 'Run your rental by talking to your assistant',
    approvals: ['Publish a listing', 'Accept a booking request', 'Refund', 'Change your bank details'],
    phrase: 'Show my dashboard',
    other: '/assistant/hosts/',
    sibling: '/en/assistant/travellers/',
    copied: 'Copied',
  },
  {
    path: '/assistant/travellers/',
    lang: 'fr',
    h1: 'Trouvez et réservez votre séjour en parlant à votre assistant',
    approvals: [
      'Réserver un séjour',
      'Payer une réservation',
      'Annuler une réservation',
      'Changer les dates d’un séjour',
    ],
    phrase: 'Montre mon passeport',
    other: '/en/assistant/travellers/',
    sibling: '/assistant/hosts/',
    copied: 'Copiée',
  },
  {
    path: '/en/assistant/travellers/',
    lang: 'en',
    h1: 'Find and book your stay by talking to your assistant',
    approvals: ['Book a stay', 'Pay for a booking', 'Cancel a booking', 'Change the dates of a stay'],
    phrase: 'Show my passport',
    other: '/assistant/travellers/',
    sibling: '/en/assistant/hosts/',
    copied: 'Copied',
  },
];

for (const t of PAGES) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${t.path} says what the assistant does and what waits for approval (${deviceName}, ${colorScheme})`, async () => {
        const { page, context, errors } = await open(t.path, { device, colorScheme });
        try {
          assert.equal(await page.getAttribute('html', 'lang'), t.lang);
          assert.equal((await page.locator('h1').textContent()).trim(), t.h1);
          assert.equal(await page.locator('#asks .say').count(), 18);
          const approvals = await page.locator('#ops span').allTextContents();
          for (const operation of t.approvals) assert.ok(approvals.includes(operation), operation);
          assert.equal((await page.locator('#mcp-url').textContent()).trim(), MCP);
          await fits(page);
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          await shot(
            page,
            `assistant-${t.path.replaceAll('/', '-').replace(/^-|-$/g, '')}-${deviceName}-${colorScheme}`,
          );
        } finally {
          await context.close();
        }
      });
    }
  }

  test(`${t.path} copies a phrase and the MCP address in one click`, async () => {
    const { page, context } = await open(t.path);
    try {
      const phrase = page.locator('#asks .say', { hasText: t.phrase });
      await phrase.click();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), t.phrase);
      assert.match(await page.locator('[role="status"]').textContent(), new RegExp(t.phrase));
      await page.locator('#copy-mcp').click();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), MCP);
      assert.equal((await page.locator('#copy-mcp').textContent()).trim(), t.copied);
    } finally {
      await context.close();
    }
  });

  test(`${t.path} leads to the other language, the other audience and connecting, by links that reach the site`, async () => {
    const { page, context } = await open(t.path);
    try {
      const hrefs = await page.locator('a[href]').evaluateAll(as => as.map(a => a.href));
      const local = [...new Set(hrefs.filter(h => h.startsWith(origin)).map(h => new URL(h).pathname))];
      for (const path of [t.other, t.sibling, t.lang === 'fr' ? '/connect/' : '/en/connect/'])
        assert.ok(local.includes(path), `${path} in ${local.join(' ')}`);
      for (const path of local) {
        const file = join(SITE, path.endsWith('/') ? `${path}index.html` : path);
        await access(file).catch(() => assert.fail(`${path} leads nowhere`));
      }
    } finally {
      await context.close();
    }
  });
}
