// Installing the app from the home page (ADR 129), in a real browser (Chromium, through Playwright): the controls in both
// languages, on a phone and on a desktop, in the light and the dark scheme; the browser's own offer where it makes one
// (`beforeinstallprompt`), the dialog with the device's steps where it does not; the controls hidden once the site runs as
// the app; and axe's WCAG 2.2 AA rules. The site is served from site/ by a static server in this process, and every request
// to another host is answered here. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page and scheme.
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
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' }; // prettier-ignore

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
const IPHONE = {
  ...PHONE,
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
};
const DESKTOP = { viewport: { width: 1280, height: 900 } };

/** The home page in a new context, outside requests answered here, the analytics events kept on window.__events. */
async function open(path, { device = DESKTOP, colorScheme = 'light', standalone = false } = {}) {
  const context = await browser.newContext({ ...device, colorScheme });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const url = route.request().url();
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[],"total":0}' });
  });
  await context.addInitScript(standalone => {
    window.__events = [];
    window.addEventListener('akoste:analytics', e => window.__events.push(e.detail));
    if (standalone) {
      const real = window.matchMedia.bind(window);
      window.matchMedia = query =>
        /display-mode:\s*standalone/.test(query) ? { matches: true, media: query, addEventListener() {}, removeEventListener() {} } : real(query); // prettier-ignore
    }
  }, standalone);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const response = await page.goto(`${origin}${path}`);
  await page.waitForLoadState('load');
  return { page, context, response, errors };
}

/** axe on what this change adds: the bar, the band, the footer and the dialog (the rest of the page is held elsewhere). */
async function axe(page, selectors = ['header.bar', '#app', 'footer']) {
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ content: AXE });
  return page.evaluate(async include => {
    const result = await window.axe.run(
      { include: include.map(s => [s]) },
      {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
      },
    );
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  }, selectors);
}

const PAGES = [
  { path: '/', lang: 'fr', title: "Installer l'app Akoste", button: "Installer l'app" },
  { path: '/en/', lang: 'en', title: 'Install the Akoste app', button: 'Install the app' },
];

for (const { path, lang, title, button } of PAGES) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${path} on a ${deviceName}, ${colorScheme}: the install controls are shown, open the steps, and pass axe`, async () => {
        const { page, context, response, errors } = await open(path, { device, colorScheme });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          const header = page.locator('header [data-install]');
          assert.ok(await header.isVisible(), 'the button in the bar is visible');
          assert.equal(await header.getAttribute('aria-label'), button);
          assert.ok(await page.locator('#app [data-install]').isVisible(), 'the button in the band is visible');
          assert.equal(await page.locator('footer [data-install]').count(), 1);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          assert.ok(overflow <= 0, `the page scrolls sideways by ${overflow}px`);
          assert.deepEqual(await axe(page), []);

          await header.click();
          const dialog = page.locator('#install-dialog');
          await dialog.waitFor({ state: 'visible' });
          assert.equal((await page.textContent('#install-title')).trim(), title);
          assert.ok((await dialog.locator(':scope > form > ol > li').count()) >= 2, 'the device has its steps');
          assert.equal(await dialog.locator('details').count(), 3, 'the three other devices are offered');
          assert.deepEqual(await page.evaluate(() => window.__events.map(e => e.name)), ['app_install_clicked']);
          assert.deepEqual(await axe(page, ['#install-dialog']), []);
          if (SHOTS) {
            await mkdir(SHOTS, { recursive: true });
            await page.screenshot({ path: join(SHOTS, `install-${lang}-${deviceName}-${colorScheme}-dialog.png`) });
          }
          await page.keyboard.press('Escape');
          await dialog.waitFor({ state: 'hidden' });
          if (SHOTS) {
            await page.locator('#app').scrollIntoViewIfNeeded();
            await page.screenshot({ path: join(SHOTS, `install-${lang}-${deviceName}-${colorScheme}-band.png`) });
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.screenshot({ path: join(SHOTS, `install-${lang}-${deviceName}-${colorScheme}-top.png`) });
          }
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      });
    }
  }
}

test('on an iPhone, the dialog leads with the steps from Safari’s Share menu', async () => {
  const { page, context } = await open('/', { device: IPHONE });
  try {
    await page.locator('#app [data-install]').click();
    const dialog = page.locator('#install-dialog');
    await dialog.waitFor({ state: 'visible' });
    assert.equal((await dialog.locator('h3').textContent()).trim(), 'Sur iPhone et iPad');
    assert.match(await dialog.locator(':scope > form > ol').textContent(), /Sur l'écran d'accueil/);
    assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Fermer');
  } finally {
    await context.close();
  }
});

test('where the browser offers to install, a click asks the browser and no dialog opens; accepted, the controls go', async () => {
  const { page, context } = await open('/en/');
  try {
    await page.evaluate(() => {
      const offer = new Event('beforeinstallprompt', { cancelable: true });
      offer.prompt = async () => (window.__prompted = true);
      offer.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(offer);
      window.__prevented = offer.defaultPrevented;
    });
    assert.equal(await page.evaluate(() => window.__prevented), true);
    await page.locator('header [data-install]').click();
    await page.waitForFunction(() => window.__prompted === true);
    await page.waitForFunction(() => [...document.querySelectorAll('[data-install]')].every(c => c.hidden));
    assert.equal(await page.locator('#install-dialog').count(), 0);
    assert.equal(await page.locator('header [data-install]').isVisible(), false);
  } finally {
    await context.close();
  }
});

test('once the site runs as the app, the install controls are hidden', async () => {
  for (const device of [PHONE, DESKTOP]) {
    const { page, context } = await open('/', { device, standalone: true });
    try {
      assert.equal(await page.locator('[data-install]').count(), 3);
      for (const control of await page.locator('[data-install]').all()) assert.equal(await control.isVisible(), false);
    } finally {
      await context.close();
    }
  }
});

test('Android colours its own bars as the site’s bars, in each scheme, on every page, and the app’s manifest is Akoste’s', async () => {
  const { readdir } = await import('node:fs/promises');
  const pages = (await readdir(SITE, { recursive: true })).filter(f => f.endsWith('.html'));
  for (const file of pages) {
    const html = await readFile(join(SITE, file), 'utf8');
    // The page reaches the screen's edges, so that Android draws its buttons over the page's own bottom bar.
    const viewport = html.match(/<meta name="viewport" content="([^"]*)"/);
    if (viewport) assert.match(viewport[1], /viewport-fit=cover/, file);
    const colours = [...html.matchAll(/<meta name="theme-color"([^>]*)>/g)].map(m => m[1]);
    if (!colours.length) continue;
    assert.deepEqual(
      colours.map(c => c.trim()),
      [
        'media="(prefers-color-scheme: light)" content="#ffffff" /',
        'media="(prefers-color-scheme: dark)" content="#123447" /',
      ],
      file,
    );
  }
  for (const colorScheme of ['light', 'dark']) {
    const { page, context } = await open('/', { device: PHONE, colorScheme });
    try {
      const { meta, bar } = await page.evaluate(() => {
        const meta = [...document.querySelectorAll('meta[name="theme-color"]')].find(m => matchMedia(m.media).matches);
        const [r, g, b] = getComputedStyle(document.querySelector('.tabbar')).backgroundColor.match(/\d+/g).map(Number);
        return { meta: meta.content, bar: '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('') };
      });
      assert.equal(meta, bar, colorScheme);
    } finally {
      await context.close();
    }
  }
  const manifest = JSON.parse(await readFile(join(SITE, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.theme_color, '#123447');
  assert.equal(manifest.background_color, '#123447');
});

test('the bar keeps to one line, and the menu groups why Akoste under one button', async () => {
  for (const { path, more, first } of [
    { path: '/', more: 'Pourquoi Akoste', first: '#prix' },
    { path: '/en/', more: 'Why Akoste', first: '#price' },
  ]) {
    for (const width of [1440, 1280, 1100, 1000, 901]) {
      const { page, context } = await open(path, { device: { viewport: { width, height: 800 } } });
      try {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(overflow <= 0, `${path} at ${width}px scrolls sideways by ${overflow}px`);
        const lines = await page.$$eval('.nav a, .nav-more-btn, .bar .pill-btn', els =>
          els.filter(e => e.offsetParent).map(e => e.getBoundingClientRect().height),
        );
        assert.ok(Math.max(...lines) < 50, `${path} at ${width}px: a link of the bar wraps (${lines})`);
      } finally {
        await context.close();
      }
    }
    const { page, context, errors } = await open(path);
    try {
      const button = page.locator('.nav-more-btn');
      const menu = page.locator('#nav-more');
      assert.equal((await button.textContent()).trim(), more);
      assert.equal(await menu.isVisible(), false);
      await button.click();
      assert.equal(await button.getAttribute('aria-expanded'), 'true');
      assert.equal(await menu.locator('a').count(), 3);
      assert.equal(await menu.locator('a').first().getAttribute('href'), first);
      assert.deepEqual(await axe(page, ['header.bar']), []);
      await page.keyboard.press('Escape');
      assert.equal(await menu.isVisible(), false);
      assert.equal(await page.evaluate(() => document.activeElement.className), 'nav-more-btn');
      await button.click();
      await menu.locator('a').first().click();
      assert.equal(await menu.isVisible(), false);
      assert.equal(await button.getAttribute('aria-expanded'), 'false');
      await button.click();
      await page.mouse.click(5, 500);
      assert.equal(await menu.isVisible(), false);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
});

test('the logo and the menu’s anchors land below the sticky bar, never under it', async () => {
  for (const [path, anchors] of [
    ['/', ['#logements', '#heberger', '#prix', '#faq']],
    ['/en/', ['#homes', '#host', '#price', '#faq']],
  ]) {
    for (const device of [DESKTOP, PHONE]) {
      const { page, context } = await open(path, { device });
      try {
        const bar = await page.$eval('header.bar', e => e.getBoundingClientRect().bottom);
        for (const anchor of anchors) {
          await page.evaluate(a => (location.hash = a), anchor);
          await page.waitForTimeout(50);
          const top = await page.$eval(anchor, e => e.getBoundingClientRect().top);
          assert.ok(top >= bar - 1, `${path}${anchor}: the section starts at ${top}px, under the bar (${bar}px)`);
        }
        await page.locator('a.brand').click();
        await page.waitForTimeout(50);
        assert.equal(await page.evaluate(() => window.scrollY), 0, 'the logo goes back to the very top');
        const h1 = await page.$eval('h1', e => e.getBoundingClientRect().top);
        assert.ok(h1 >= bar, `the title starts at ${h1}px, under the bar (${bar}px)`);
      } finally {
        await context.close();
      }
    }
  }
});
