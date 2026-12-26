// The /connect page in a real browser (Chromium, through Playwright): rendering in both languages, on a phone and on a
// desktop, in the light and the dark scheme; the links it sends people to; the keyboard; the clipboard; the analytics
// events it announces; and axe's WCAG 2.2 AA rules. The site is served from site/ by a static server in this process,
// and every request to another host is answered here: no assistant, font or API is reached, nothing is installed,
// nobody signs in. `yarn test:web`; SCREENSHOTS=<dir> also writes a screenshot of each page and scheme.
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
const MCP = 'https://api.akoste.exostic.com/mcp';
const CLAUDE_LINK =
  'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Akoste&connectorUrl=' +
  encodeURIComponent(MCP);

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain' }; // prettier-ignore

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

/** A page of a new context, with every outside request mocked and the analytics events recorded on window.__events. */
async function open(path, { device = DESKTOP, colorScheme = 'light', patch } = {}) {
  const context = await browser.newContext({
    ...device,
    colorScheme,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const url = route.request().url();
    if (/fonts\.(googleapis|gstatic)\.com/.test(url))
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: `<title>mocked</title><p>${url}</p>` });
  });
  if (patch) {
    await context.route(`${origin}${path}`, async route => {
      const response = await route.fetch();
      route.fulfill({ response, body: patch(await response.text()) });
    });
  }
  await context.addInitScript(() => {
    window.__events = [];
    window.addEventListener('akoste:analytics', e => window.__events.push(e.detail));
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const response = await page.goto(`${origin}${path}`);
  await page.waitForSelector('.int-card');
  return { page, context, response, errors };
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
  { path: '/connect/', lang: 'fr', h1: 'Votre prochain séjour. Votre IA préférée.' },
  { path: '/en/connect/', lang: 'en', h1: 'Your next stay. Your favorite AI.' },
];

for (const { path, lang, h1 } of PAGES) {
  for (const [deviceName, device] of [
    ['phone', PHONE],
    ['desktop', DESKTOP],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      test(`${path} on a ${deviceName}, ${colorScheme}: public, rendered, fits, and passes axe`, async () => {
        const { page, context, response, errors } = await open(path, { device, colorScheme });
        try {
          assert.equal(response.status(), 200);
          assert.equal(await page.getAttribute('html', 'lang'), lang);
          assert.equal((await page.textContent('h1')).replace(/\s+/g, ' ').trim(), h1);
          const cards = await page.$$eval('.int-card', cs => cs.map(c => [c.dataset.integration, c.dataset.status]));
          assert.deepEqual(cards, [
            ['chatgpt', 'manual_setup'],
            ['claude', 'available'],
            ['gemini', 'coming_soon'],
            ['mcp', 'manual_setup'],
          ]);
          assert.equal(await page.locator('.prompt').count(), 8);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          assert.ok(overflow <= 0, `the page scrolls sideways by ${overflow}px`);
          // Every manual setup open, so that axe reads the steps too.
          for (const s of await page.$$('details.manual > summary')) await s.click();
          // The clicks scrolled the page: back at its top, no link is left under the sticky bar, beside its logo.
          await page.evaluate(() => window.scrollTo(0, 0));
          assert.deepEqual(await axe(page), []);
          assert.deepEqual(errors, []);
          if (SHOTS) {
            await mkdir(SHOTS, { recursive: true });
            await page.evaluate(() => document.querySelectorAll('details.manual').forEach(d => (d.open = false)));
            await page.screenshot({
              path: join(SHOTS, `connect-${lang}-${deviceName}-${colorScheme}.png`),
              fullPage: true,
            });
          }
        } finally {
          await context.close();
        }
      });
    }
  }
}

test('the home pages lead to /connect, in French and in English', async () => {
  for (const [home, label, target] of [
    ['/', 'Connecter votre IA', '/connect/'],
    ['/en/', 'Connect your AI', '/en/connect/'],
  ]) {
    const context = await browser.newContext(DESKTOP);
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.fulfill({ status: 200, body: '' }));
    const page = await context.newPage();
    await page.goto(`${origin}${home}`);
    await page.locator('footer').getByRole('link', { name: label }).click();
    await page.waitForSelector('.int-card');
    assert.equal(new URL(page.url()).pathname, target);
    await context.close();
  }
});

test("Claude's button opens the documented install link in a new tab, and records the click only", async () => {
  const { page, context } = await open('/en/connect/');
  try {
    const link = page.locator('[data-integration="claude"] a[data-action="install"]');
    assert.equal(await link.getAttribute('href'), CLAUDE_LINK);
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.match(await link.getAttribute('rel'), /noopener/);
    assert.match(await link.getAttribute('rel'), /noreferrer/);
    assert.match(await link.innerText(), /Connect to Claude/);
    assert.match((await link.textContent()) || '', /opens in a new tab/);
    const [popup] = await Promise.all([context.waitForEvent('page'), link.click()]);
    await popup.waitForLoadState();
    assert.equal(popup.url(), CLAUDE_LINK);
    const events = await page.evaluate(() => window.__events);
    assert.deepEqual(events.at(-1), { name: 'integration_install_clicked', integration: 'claude' });
    assert.ok(
      !events.some(e => /install(ed|ation_succeeded)/.test(e.name) && e.name !== 'integration_install_clicked'),
    );
  } finally {
    await context.close();
  }
});

test('ChatGPT has no install link until its app is published: its steps open from the keyboard', async () => {
  const { page, context } = await open('/en/connect/');
  try {
    const card = page.locator('[data-integration="chatgpt"]');
    assert.equal(await card.locator('a[data-action="install"]').count(), 0);
    const summary = card.locator('summary');
    assert.match(await summary.innerText(), /Show the steps/);
    assert.equal(await card.locator('.steps').isVisible(), false);
    await summary.focus();
    await page.keyboard.press('Enter');
    assert.equal(await card.locator('.steps').isVisible(), true);
    // The label and the event follow the details' toggle event, which the browser fires after the click.
    await page.waitForFunction(() =>
      /Hide the steps/.test(document.querySelector('[data-integration="chatgpt"] summary').textContent),
    );
    await page.waitForFunction(() => window.__events.some(e => e.name === 'integration_manual_setup_opened'));
    assert.equal(await card.locator('.steps > li').count(), 6);
    assert.equal(await card.locator('.steps a').first().getAttribute('href'), 'https://chatgpt.com/plugins');
    assert.equal(await card.locator('.steps code.mcp-url').innerText(), MCP);
    const events = await page.evaluate(() => window.__events);
    assert.deepEqual(events.at(-1), { name: 'integration_manual_setup_opened', integration: 'chatgpt' });
  } finally {
    await context.close();
  }
});

test("ChatGPT's button appears once the app's address is configured", async () => {
  const app = 'https://chatgpt.com/apps/akoste';
  const { page, context } = await open('/en/connect/', {
    patch: html =>
      html.replace(
        '<meta charset="utf-8" />',
        `<meta charset="utf-8" /><meta name="akoste-chatgpt-app" content="${app}" />`,
      ),
  });
  try {
    const link = page.locator('[data-integration="chatgpt"] a[data-action="install"]');
    assert.equal(await link.getAttribute('href'), app);
    assert.match(await link.innerText(), /Open in ChatGPT/);
  } finally {
    await context.close();
  }
});

test('Gemini says it is coming, and offers nothing to click', async () => {
  const { page, context } = await open('/connect/');
  try {
    const card = page.locator('[data-integration="gemini"]');
    assert.equal(await card.locator('.status').innerText(), 'Bientôt');
    assert.equal(await card.locator('a, button, summary').count(), 0);
  } finally {
    await context.close();
  }
});

test('the MCP URL and a prompt are copied, confirmed on the button and to a screen reader', async () => {
  const { page, context } = await open('/en/connect/');
  try {
    const card = page.locator('[data-integration="mcp"]');
    assert.match(await card.innerText(), /Streamable HTTP/);
    assert.match(await card.innerText(), /OAuth 2\.1/);
    const button = card.locator('.mcp-field > button.copy').first();
    assert.equal(await button.getAttribute('aria-label'), 'Copy the MCP server URL');
    await button.click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), MCP);
    assert.equal(await button.innerText(), 'Copied');
    await page.waitForFunction(() => document.getElementById('connect-announcer').textContent !== '');
    assert.equal(await page.textContent('#connect-announcer'), 'Copied to the clipboard.');

    const prompt = page.locator('[data-prompt="barcelona-under-100"] button.copy');
    await prompt.focus();
    await page.keyboard.press('Enter');
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      'Find accommodation in Barcelona for less than €100 per night.',
    );
    const events = await page.evaluate(() => window.__events);
    assert.deepEqual(
      events.map(e => e.name),
      ['connect_page_viewed', 'mcp_url_copied', 'example_prompt_copied'],
    );
    assert.deepEqual(events[2], { name: 'example_prompt_copied', prompt: 'barcelona-under-100' });
    for (const e of events) for (const k of Object.keys(e)) assert.ok(['name', 'integration', 'prompt'].includes(k), k);
  } finally {
    await context.close();
  }
});

test('a refused clipboard says so and selects the text to copy by hand', async () => {
  const { page, context } = await open('/en/connect/');
  try {
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
      document.execCommand = () => false;
    });
    const button = page.locator('[data-integration="mcp"] .mcp-field > button.copy').first();
    await button.click();
    await page.waitForFunction(() => document.getElementById('connect-announcer').textContent !== '');
    assert.equal(await button.getAttribute('data-state'), 'failed');
    assert.match(await page.textContent('#connect-announcer'), /Could not copy/);
    assert.equal(await page.evaluate(() => String(window.getSelection())), MCP);
  } finally {
    await context.close();
  }
});

test('without an MCP endpoint, the page says so instead of offering a broken install', async () => {
  const { page, context, errors } = await open('/en/connect/', {
    patch: html =>
      html.replace('<meta charset="utf-8" />', '<meta charset="utf-8" /><meta name="akoste-mcp" content="" />'),
  });
  try {
    const cards = await page.$$eval('.int-card', cs => cs.map(c => c.dataset.status));
    assert.deepEqual(cards, ['unavailable', 'unavailable', 'coming_soon', 'unavailable']);
    assert.equal(await page.locator('a[data-action="install"]').count(), 0);
    assert.match(await page.locator('[data-integration="claude"] .notice.error').innerText(), /not configured/);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the keyboard: the skip link comes first, and every focus is visible', async () => {
  const { page, context } = await open('/en/connect/');
  try {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'skip');
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      const outline = await page.evaluate(() => {
        const s = getComputedStyle(document.activeElement);
        return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
      });
      assert.ok(outline.style !== 'none' && outline.width >= 2, JSON.stringify(outline));
    }
  } finally {
    await context.close();
  }
});

test('on a phone, the header is the site’s, one line, sticky as the page scrolls; the page’s sections follow it', async () => {
  for (const [path, lang] of [
    ['/connect/', 'English'],
    ['/en/connect/', 'Français'],
  ]) {
    const { page, context } = await open(path, { device: PHONE, colorScheme: 'dark' });
    try {
      const bar = await page.locator('header.bar').boundingBox();
      assert.ok(bar.height <= 72, `the header is ${bar.height}px high`);
      assert.equal((await page.locator('#other-lang').textContent()).trim(), lang);
      assert.equal(await page.locator('.page-toc a:visible').count(), 2);
      await page.mouse.wheel(0, 1500);
      await page.waitForFunction(() => window.scrollY > 1000);
      assert.equal((await page.locator('header.bar').boundingBox()).y, 0);
    } finally {
      await context.close();
    }
  }
  const { page, context } = await open('/en/connect/');
  try {
    assert.deepEqual(await page.locator('.page-toc a').evaluateAll(links => links.map(a => a.getAttribute('href'))), [
      '#assistants',
      '#examples',
    ]);
  } finally {
    await context.close();
  }
});

test('the home pages show hosts the way to the assistant that lets and manages their place above the fold on a phone, and it passes axe', async () => {
  for (const [home, target, words] of [
    ['/', '/assistant/hosts/', /Louez et gérez votre logement avec votre\sIA/],
    ['/en/', '/en/assistant/hosts/', /Let and manage your place with your\sAI/],
  ]) {
    for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({ ...PHONE, colorScheme });
      await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.fulfill({ status: 200, body: '' }));
      const page = await context.newPage();
      try {
        await page.goto(`${origin}${home}`);
        const badge = page.locator('.hero a.announce');
        assert.match(await badge.innerText(), words);
        const box = await badge.boundingBox();
        assert.ok(box.y + box.height <= 812, `the badge ends at ${box.y + box.height}px`);
        await page.addScriptTag({ content: AXE });
        const violations = await page.evaluate(async () => {
          const result = await window.axe.run(
            { include: [['.hero a.announce'], ['.ai-actions']] },
            { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } },
          );
          return result.violations.map(v => v.id);
        });
        assert.deepEqual(violations, []);
        await badge.click();
        await page.waitForURL(u => new URL(u).pathname === target);
        assert.equal(new URL(page.url()).pathname, target);
      } finally {
        await context.close();
      }
    }
  }
});
