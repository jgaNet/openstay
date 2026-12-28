// The site's navigation (nav/nav.mjs, web/static/nav.js), in a real browser (Chromium, through Playwright): a visitor sees the
// links of the home page and the way to sign in; a signed-in account sees its own links, the account menu and, on a phone,
// the bar of shortcuts at the bottom; an account that lets homes, or an administrator, sees what is theirs, learnt from the
// API; the mobile menu holds every link; signing out forgets the session; the page in the other language keeps the
// address's query; the account page's shortcuts are the account menu's entries; and axe's WCAG 2.2 AA rules. The site is
// served from web/dist by a static server in this process, and the API is answered here. `yarn test:web`.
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
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }; // prettier-ignore
const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 900 } };
const TOKEN = 'account-1.1.signature-of-the-session';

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

/**
 * A page in a new context. `roles` is what GET /accounts/me answers (signed in when given), `admin` whether the
 * administrators' list answers; every other request to the API is answered with nothing.
 */
async function open(path, { device = DESKTOP, roles, admin = false, photo = null, colorScheme = 'light' } = {}) {
  const context = await browser.newContext({ ...device, colorScheme, reducedMotion: 'reduce' });
  const asked = [];
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const url = new URL(route.request().url());
    asked.push(url.pathname);
    const json = (status, body) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname.endsWith('/accounts/me')) return json(200, { id: 'account-1', email: 'a@example.com', roles, emailVerified: true, twoFactor: false, language: 'fr' }); // prettier-ignore
    if (url.pathname.endsWith('/admin/verification-requests')) return admin ? json(200, []) : json(403, { error: 'NotAllowed' }); // prettier-ignore
    if (url.pathname.endsWith('/accounts/me/passport')) return json(200, { photo: photo && { dataUrl: photo } });
    if (url.pathname.endsWith('/conversations/unread')) return json(200, { total: 0, conversations: [] });
    return json(200, { items: [], total: 0 });
  });
  // Signed in once, in this tab: a sign-out stays signed out on the next page.
  if (roles) {
    await context.addInitScript(token => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('akoste.token', token);
    }, TOKEN);
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}${path}`);
  await page.waitForLoadState('load');
  return { page, context, errors, asked };
}

async function axe(page, selectors) {
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ content: AXE });
  return page.evaluate(async include => {
    const result = await window.axe.run(
      { include: include.map(s => [s]) },
      { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } },
    );
    return result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  }, selectors);
}

const visible = (page, selector) =>
  page.$$eval(selector, els => els.filter(e => e.checkVisibility()).map(e => e.textContent.trim()));

const MENU = {
  fr: ['Mon compte', 'Messages', 'Notifications', 'Tableau de bord', 'Mes voyages', 'Mes réservations', 'Mon calendrier', 'Mon passeport', 'Mes dons', 'Aujourd’hui', 'Réservations reçues', 'Mes annonces', 'Mes établissements', 'Mes reversements', 'Administration'], // prettier-ignore
  en: ['My account', 'Messages', 'Notifications', 'Dashboard', 'My trips', 'My bookings', 'My calendar', 'My passport', 'My donations', 'Today', 'Bookings received', 'My listings', 'My establishments', 'My payouts', 'Administration'], // prettier-ignore
};

for (const [path, lang] of [
  ['/', 'fr'],
  ['/en/', 'en'],
  ['/search/', 'fr'],
  ['/en/listing/', 'en'],
]) {
  test(`${path}: a visitor sees the links of the site and the way to sign in, never the account's`, async () => {
    const { page, context, errors, asked } = await open(path);
    try {
      const signIn = lang === 'fr' ? 'Se connecter' : 'Sign in';
      assert.deepEqual(await visible(page, 'header.bar .bar-actions > a.primary'), [signIn]);
      assert.equal(await page.locator('.account-btn').isVisible(), false);
      assert.equal(await page.locator('.tabbar').isVisible(), false);
      assert.equal((await visible(page, '.nav > a')).length, 3, 'search, host and the AI assistants');
      assert.equal(await page.locator('.nav-more-btn').isVisible(), true);
      assert.ok(!asked.some(p => p.endsWith('/accounts/me')), 'nobody signed in: the API is not asked who it is');
      assert.deepEqual(await axe(page, ['header.bar']), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

for (const lang of ['fr', 'en']) {
  const base = lang === 'fr' ? '' : '/en';
  test(`${lang}: signed in, the bar holds the account's links and its menu, the page it is on marked`, async () => {
    const { page, context, errors } = await open(`${base}/bookings/`, { roles: ['traveller', 'host'], admin: true });
    try {
      await page.waitForFunction(() => document.documentElement.classList.contains('is-admin'));
      assert.equal(await page.locator('.bar-actions > a.primary').isVisible(), false);
      assert.equal(await page.locator('.nav-more-btn').isVisible(), false);
      assert.equal(await page.getAttribute('.nav a[aria-current="page"]', 'href'), '../bookings/');
      const button = page.locator('.account-btn');
      await button.click();
      assert.equal(await button.getAttribute('aria-expanded'), 'true');
      assert.deepEqual(await visible(page, '#account-menu > a'), MENU[lang]);
      assert.deepEqual(
        await visible(page, '#account-menu .menu-group'),
        lang === 'fr' ? ['Voyageur', 'Hôte'] : ['Traveller', 'Host'],
      );
      assert.equal(await page.locator('#account-menu > a[aria-current="page"]').count(), 1);
      assert.deepEqual(await axe(page, ['header.bar']), []);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#account-menu').isVisible(), false);
      assert.equal(await page.evaluate(() => document.activeElement.className), 'account-btn');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

test('a traveller who lets no home, and is no administrator, sees neither the host’s entries nor the administration', async () => {
  const { page, context } = await open('/account/', { roles: ['traveller'] });
  try {
    await page.waitForFunction(() => localStorage.getItem('akoste.nav'));
    await page.locator('.account-btn').click();
    assert.deepEqual(await visible(page, '#account-menu > a'), ['Mon compte', 'Messages', 'Notifications', 'Tableau de bord', 'Mes voyages', 'Mes réservations', 'Mon calendrier', 'Mon passeport', 'Mes dons']); // prettier-ignore
    assert.deepEqual(await visible(page, '#account-menu .menu-group'), [], 'one space: no headings');
    assert.equal(await page.locator('header .bar-actions .space-switch').isVisible(), false, 'and no switch');
    // What was learnt is kept for the next page, which draws its header in its final state at once.
    const kept = JSON.parse(await page.evaluate(() => localStorage.getItem('akoste.nav')));
    assert.equal(kept.host, false);
    assert.equal(kept.admin, false);
    assert.ok(!JSON.stringify(kept).includes(TOKEN), 'the token itself is not kept again');
  } finally {
    await context.close();
  }
});

test('an account that lets homes switches between the traveller’s space and the host’s, each with its own links (ADR 235)', async () => {
  // The pages' own reads are answered with nothing here: only the header is held.
  const { page, context } = await open('/bookings/', { roles: ['traveller', 'host'] });
  try {
    await page.waitForFunction(() => document.documentElement.classList.contains('is-host'));
    const switcher = page.locator('header .bar-actions .space-switch');
    assert.ok(await switcher.isVisible());
    assert.equal(await switcher.locator('[aria-current="true"]').textContent(), 'Voyageur');
    assert.deepEqual(await visible(page, '.nav > a'), ['Rechercher', 'Mes réservations', 'Mes voyages', 'Messages']);
    assert.deepEqual(await axe(page, ['header.bar']), []);

    await switcher.getByText('Hôte').click();
    await page.waitForURL(/\/host\/today\/\?space=host$/);
    await page.waitForFunction(() => document.documentElement.classList.contains('space-host'));
    assert.equal(await switcher.locator('[aria-current="true"]').textContent(), 'Hôte');
    // The host's space is marked: a line of the sun's colour under the bar, the switch's host side filled with it.
    assert.match(await page.$eval('header.bar', bar => getComputedStyle(bar).boxShadow), /rgb\(245, 184, 0\)/);
    assert.equal(
      await switcher.locator('[aria-current="true"]').evaluate(a => getComputedStyle(a).backgroundColor),
      'rgb(245, 184, 0)',
    );
    // In the host's space the logo goes to their day, and the home page sends them on to it.
    assert.equal(await page.getAttribute('header.bar a.brand', 'href'), '../../host/today/');
    await page.goto(origin + '/');
    await page.waitForURL(/\/host\/today\/$/);
    assert.deepEqual(await visible(page, '.nav > a'), ['Aujourd’hui', 'Réservations', 'Annonces', 'Messages']); // prettier-ignore
    assert.deepEqual(await axe(page, ['header.bar']), []);

    // A page of both spaces keeps the one the person was in.
    await page.goto(origin + '/messages/');
    await page.waitForFunction(() => document.documentElement.classList.contains('space-host'));
    assert.deepEqual(await visible(page, '.nav > a'), ['Aujourd’hui', 'Réservations', 'Annonces', 'Messages']); // prettier-ignore
    await page.goto(origin + '/search/');
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('space-host')), false);
    // Back to the host's, then the switch's traveller side: the home page, its search, and not the host's day.
    await page.goto(origin + '/host/today/');
    await page.waitForFunction(() => document.documentElement.classList.contains('space-host'));
    await switcher.getByText('Voyageur').click();
    await page.waitForURL(/\/\?space=traveller$/);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('space-host')), false);
    await page.goto(origin + '/');
    assert.equal(new URL(page.url()).pathname, '/');
  } finally {
    await context.close();
  }
});

test('on a phone, the host’s space has its own four shortcuts, and the bar its switch, two icons', async () => {
  const { page, context, errors } = await open('/host/', { device: PHONE, roles: ['host'] });
  try {
    await page.waitForFunction(() => document.documentElement.classList.contains('space-host'));
    assert.deepEqual(await visible(page, '.tabbar a'), ['Aujourd’hui', 'Réservations', 'Annonces', 'Messages']);
    assert.equal(await page.getAttribute('.tabbar a[aria-current="page"]', 'href'), '../host/');
    // The switch stays in the bar on a phone, its two icons alone, the host's side filled with the sun's colour.
    const inBar = page.locator('header .bar-actions .space-switch');
    assert.ok(await inBar.isVisible(), 'the switch is in the bar');
    assert.deepEqual(await inBar.locator('a').evaluateAll(links => links.map(a => a.getAttribute('aria-label'))), [
      'Voyageur',
      'Hôte',
    ]);
    assert.equal(await inBar.locator('a span').first().isVisible(), false, 'its icons alone');
    assert.equal(
      await page.$eval('.tabbar a[aria-current="page"]', a => getComputedStyle(a, '::before').backgroundColor),
      'rgb(245, 184, 0)',
    );
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `the bar fits a phone (${overflow}px too wide)`);
    await page.locator('.menu-btn').click();
    const switcher = page.locator('#nav-panel .space-switch');
    assert.ok(await switcher.isVisible());
    assert.equal(await switcher.locator('[aria-current="true"]').textContent(), 'Hôte');
    // The menu runs down to the shortcuts, with no gap between them, and its last button scrolls clear of them.
    const [panelEnd, tabsTop] = await page.evaluate(() => [
      document.querySelector('#nav-panel').getBoundingClientRect().bottom,
      document.querySelector('.tabbar').getBoundingClientRect().top,
    ]);
    assert.ok(panelEnd >= tabsTop, `the menu ends at ${panelEnd}px, the shortcuts start at ${tabsTop}px`);
    await page.locator('#nav-panel').evaluate(panel => panel.scrollTo(0, panel.scrollHeight));
    const signOut = await page.locator('#nav-panel [data-signout]').boundingBox();
    assert.ok(signOut.y + signOut.height <= tabsTop, 'the sign-out button above the shortcuts');
    // Signed in on a phone, no footer, as an app has none: help and the legal texts are in the menu.
    assert.equal(await page.locator('.site-foot').isVisible(), false);
    assert.deepEqual(await visible(page, '#nav-panel .panel-legal a'), [
      'Aide',
      'Conditions',
      'Mentions légales',
      'Confidentialité',
    ]);
    assert.deepEqual(await axe(page, ['header.bar', '.tabbar']), []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the account page names no page: they are all in the menu', async () => {
  for (const path of ['/account/', '/en/account/']) {
    const { page, context } = await open(path, { roles: ['host'], admin: true });
    try {
      await page.waitForFunction(() => document.documentElement.classList.contains('is-admin'));
      assert.equal(await page.locator('main nav, .account-shortcuts').count(), 0);
      assert.ok((await page.locator('#account-menu > a').count()) > 5, 'the menu still holds the pages');
    } finally {
      await context.close();
    }
  }
});

test('on a phone, signed in: the menu button holds every link, and four shortcuts stay at the bottom', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { page, context, errors } = await open('/search/', { device: PHONE, roles: ['host'], colorScheme });
    try {
      assert.equal(await page.locator('.nav').isVisible(), false);
      const tabbar = page.locator('.tabbar');
      assert.ok(await tabbar.isVisible());
      // A traveller's trip, search, bookings and messages: the account is at the top, its avatar in the menu button's place.
      assert.deepEqual(await visible(page, '.tabbar a'), ['Voyage', 'Rechercher', 'Réservations', 'Messages']);
      assert.equal(await page.getAttribute('.tabbar a[aria-current="page"]', 'href'), '../search/');
      await page.waitForFunction(() => document.documentElement.classList.contains('signed-in'));
      const named = await page.$eval('.menu-btn', b => [...b.querySelectorAll('.menu-name')].filter(s => getComputedStyle(s).display !== 'none').map(s => s.textContent)); // prettier-ignore
      assert.deepEqual(named, ['Mon compte'], 'the menu button is the account, by its name');
      assert.ok(await page.locator('.menu-btn .avatar').isVisible());
      // Signed in, the logo goes back to the traveller's own space, their trip, as an app's home.
      assert.equal(await page.getAttribute('header.bar a.brand', 'href'), '../today/');
      const box = await tabbar.boundingBox();
      assert.ok(Math.abs(box.y + box.height - 812) <= 1, `the shortcuts sit at the bottom (${box.y + box.height})`);
      const bar = await page.locator('header.bar').boundingBox();
      assert.ok(bar.height <= 72, `the bar is one line (${bar.height}px)`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 0, `the page scrolls sideways by ${overflow}px`);

      const menu = page.locator('.menu-btn');
      await menu.click();
      assert.equal(await menu.getAttribute('aria-expanded'), 'true');
      await page.waitForFunction(() => document.documentElement.classList.contains('is-host'));
      const links = await visible(page, '#nav-panel a');
      for (const name of ['Rechercher', 'Mon compte', 'Mes réservations', 'Mes annonces', 'English']) {
        assert.ok(links.includes(name), `the menu holds ${name}: ${links}`);
      }
      assert.ok(!links.includes('Administration'));
      assert.deepEqual(await axe(page, ['header.bar', '.tabbar']), []);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#nav-panel').isVisible(), false);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
});

test('on a phone, a visitor opens the menu, and a link followed closes it', async () => {
  const { page, context } = await open('/', { device: PHONE });
  try {
    assert.equal(await page.locator('.tabbar').isVisible(), false);
    assert.ok(await page.locator('header [data-install]').isVisible());
    await page.locator('.menu-btn').click();
    assert.deepEqual(await visible(page, '#nav-panel .panel-group:not([data-when]) a'), ['Rechercher', 'Héberger', 'Assistants IA']); // prettier-ignore
    await page.locator('#nav-panel a[href="#faq"]').click();
    assert.equal(await page.locator('#nav-panel').isVisible(), false);
    assert.equal(await page.locator('.menu-btn').getAttribute('aria-expanded'), 'false');
  } finally {
    await context.close();
  }
});

test('signing out from the mobile menu forgets the session and goes home', async () => {
  const { page, context } = await open('/en/messages/', { device: PHONE, roles: ['traveller'] });
  try {
    await page.locator('.menu-btn').click();
    await page.locator('#nav-panel [data-signout]').click();
    await page.waitForURL(url => url.pathname === '/en/');
    assert.equal(await page.evaluate(() => localStorage.getItem('akoste.token')), null);
    assert.equal(await page.evaluate(() => localStorage.getItem('akoste.nav')), null);
    assert.equal(await page.locator('.bar-actions > a.primary').isVisible(), true);
  } finally {
    await context.close();
  }
});

test('on a small phone, an administrator who lets homes reaches the sign-out button at the end of the menu, above the shortcuts', async () => {
  const { page, context } = await open('/search/', {
    device: { ...PHONE, viewport: { width: 375, height: 667 } },
    roles: ['host'],
    admin: true,
  });
  try {
    await page.locator('.menu-btn').click();
    const signOut = page.locator('#nav-panel [data-signout]');
    await signOut.evaluate(button => button.scrollIntoView({ block: 'end' }));
    const box = await signOut.boundingBox();
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-signout]') !== null, {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    });
    assert.ok(hit, 'the shortcuts at the bottom cover the sign-out button');
    const tabbarTop = await page.locator('.tabbar').evaluate(bar => bar.getBoundingClientRect().top);
    assert.ok(box.y + box.height <= tabbarTop, 'the end of the menu is under the shortcuts');
  } finally {
    await context.close();
  }
});

test('the page in the other language is the same page: it keeps what the address asks', async () => {
  const { page, context } = await open('/listing/?id=listing-1');
  try {
    assert.equal(await page.getAttribute('#other-lang', 'href'), '../en/listing/?id=listing-1');
    assert.equal(await page.getAttribute('#nav-panel [data-other-lang]', 'href'), '../en/listing/?id=listing-1');
  } finally {
    await context.close();
  }
});

// A 2×2 picture, red: the avatar is drawn from it, made small.
const RED =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAwMDAxMDAAAAeAgMB0Rg7wQAAAABJRU5ErkJggg==';

test('signed in, the account button shows the account’s avatar: the first letter of its email, or its passport photo', async () => {
  for (const [photo, expect] of [
    [null, 'initial'],
    [RED, 'photo'],
  ]) {
    const { page, context, errors } = await open('/', { roles: ['traveller'], photo });
    try {
      await page.waitForFunction(() => localStorage.getItem('akoste.nav'));
      const avatar = page.locator('.account-btn .avatar');
      await page.waitForFunction(k => document.documentElement.classList.contains(`has-avatar-${k}`), expect);
      const drawn = await avatar.evaluate(e => ({
        letter: getComputedStyle(e, '::after').content,
        image: getComputedStyle(e).backgroundImage,
        icon: getComputedStyle(e.querySelector('svg')).display,
      }));
      assert.equal(drawn.icon, 'none', 'the icon gives way to the avatar');
      if (expect === 'initial') assert.equal(drawn.letter, '"A"');
      else assert.match(drawn.image, /^url\("data:image\/jpeg;base64,/);
      // The next page draws it at once, from what this one learnt.
      await page.reload();
      assert.ok(await page.evaluate(k => document.documentElement.classList.contains(`has-avatar-${k}`), expect));
      assert.deepEqual(await axe(page, ['header.bar']), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
});

const FOOTER = {
  fr: ['Akoste', 'Assistants IA', 'Aide et légal'],
  en: ['Akoste', 'AI assistants', 'Help and legal'],
};

// The footer every page carries (ADR 180): the same three columns everywhere, the page shown marked, and the pages that had a
// header of their own now carry the site's, their sections kept as a row under it.
for (const [path, lang, current] of [
  ['/', 'fr', null],
  ['/privacy/', 'fr', '/privacy/'],
  ['/en/terms/', 'en', '/en/terms/'],
  ['/connect/', 'fr', '/connect/'],
  ['/en/developers/', 'en', '/en/developers/'],
  ['/assistant/hosts/', 'fr', '/assistant/hosts/'],
  ['/search/', 'fr', '/search/'],
]) {
  for (const colorScheme of ['light', 'dark']) {
    test(`${path} (${colorScheme}): the site's header and footer, the page shown marked, and axe passes on both`, async () => {
      const { page, context, errors } = await open(path, { colorScheme });
      try {
        assert.equal(await page.locator('header.bar').count(), 1);
        assert.equal(await page.locator('footer').count(), 1);
        assert.deepEqual(await visible(page, '.site-foot .foot-title'), FOOTER[lang]);
        const marked = await page.$$eval('.site-foot [aria-current="page"]', links =>
          links.map(a => new URL(a.href).pathname),
        );
        assert.deepEqual(marked, current ? [current] : []);
        const other = await page.locator('.site-foot .foot-meta a[hreflang]').getAttribute('href');
        assert.equal(other, await page.locator('#other-lang').getAttribute('href'));
        assert.deepEqual(await axe(page, ['header.bar', '.site-foot']), []);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  }
}

for (const [path, titles] of [
  ['/privacy/', FOOTER.fr],
  ['/en/terms/', FOOTER.en],
]) {
  test(`${path}: on a phone the footer's columns fold under their titles, a touch opens one; on a desktop all are open`, async () => {
    const { page, context, errors } = await open(path, { device: PHONE });
    try {
      assert.deepEqual(await visible(page, '.site-foot .foot-title'), titles);
      assert.deepEqual(await page.$$eval('.site-foot details.foot-col', cols => cols.map(c => c.open)), [
        false,
        false,
        false,
      ]);
      assert.equal(await page.locator('.site-foot .foot-col a:visible').count(), 0);
      // The footer took nearly a screen with its three columns open; folded, under half of one.
      const height = (await page.locator('.site-foot').boundingBox()).height;
      assert.ok(height < 0.5 * 812, `${Math.round(height)}px`);
      await page.click('.site-foot .foot-col:nth-child(3) > summary');
      assert.deepEqual(await page.$$eval('.site-foot details.foot-col', cols => cols.map(c => c.open)), [
        false,
        false,
        true,
      ]);
      assert.equal(await page.locator('.site-foot .foot-col:nth-child(3) a:visible').count(), 4);
      // The other language and the licence stay in sight.
      assert.equal(await page.isVisible('.site-foot .foot-meta a[hreflang]'), true);
      assert.deepEqual(await axe(page, ['.site-foot']), []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
    const wide = await open(path);
    try {
      assert.deepEqual(await wide.page.$$eval('.site-foot details.foot-col', cols => cols.map(c => c.open)), [
        true,
        true,
        true,
      ]);
      // On a desktop a title is a title: a click does not fold its column, and the keyboard does not stop on it.
      await wide.page.click('.site-foot .foot-col:nth-child(1) > summary', { force: true });
      assert.equal(await wide.page.$eval('.site-foot details.foot-col', c => c.open), true);
      assert.equal(await wide.page.getAttribute('.site-foot .foot-col:nth-child(1) > summary', 'tabindex'), '-1');
    } finally {
      await wide.context.close();
    }
  });
}

test('on a phone, signed in, the page has no footer, as an app has none: its end stays above the shortcuts', async () => {
  const { page, context } = await open('/privacy/', { device: PHONE, roles: ['traveller'] });
  try {
    await page.waitForFunction(() => document.documentElement.classList.contains('signed-in'));
    assert.equal(await page.locator('.site-foot').isVisible(), false);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const main = await page.locator('main').boundingBox();
    const tabbar = await page.locator('.tabbar').boundingBox();
    assert.ok(
      main.y + main.height <= tabbar.y + 1,
      `the page ends at ${main.y + main.height}px, the shortcuts start at ${tabbar.y}px`,
    );
  } finally {
    await context.close();
  }
});
