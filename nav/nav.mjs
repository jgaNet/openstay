/**
 * The site's navigation, written once: the header of every page of the app and of the home page, its account menu, the
 * mobile menu behind the menu button and the bar of shortcuts at the bottom of a phone's screen once signed in, and the
 * account page's shortcuts, which are the account menu's entries in its order and under its names. Two commands keep the
 * pages in step with this file:
 *
 *   yarn nav:apply   writes the header between `<!-- nav:start -->` and `<!-- nav:end -->` in every page below (the first
 *                    time, in place of the page's `<header class="bar">`), and the account page's shortcuts between
 *                    `<!-- nav:account:start -->` and `<!-- nav:account:end -->`.
 *   yarn nav:check   refuses a page whose header, or shortcuts, are not the ones this file writes.
 *
 * What a visitor and a signed-in account see differs on the page itself: every entry carries `data-when` (out, in, host,
 * admin), and site/nav.js sets the classes of <html> that show them (signed-in, is-host, is-admin) before the header is
 * drawn. The lockup inside the brand link is the page's own: brand/brand.mjs keeps it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SITE = join(ROOT, 'site');
const say = text => process.stdout.write(`${text}\n`);
const complain = text => process.stderr.write(`${text}\n`);

/** The pages that carry the header, by their folder under the language's root ('' is the home page). */
const PAGES = [
  '',
  'search/',
  'explore/',
  'experience/',
  'listing/',
  'room/',
  'h/',
  'request/',
  'bookings/',
  'invoice/',
  'messages/',
  'notifications/',
  'approvals/',
  'account/',
  'passport/',
  'donate/',
  'host/',
  'experiences/',
  'host-bookings/',
  'host/payouts/',
  'hotels/',
  'photos/',
  'passport-photo/',
  'login/',
  'signup/',
  'reset/',
  'admin/verifications/',
  'admin/acting/',
  'admin/messages/',
  'admin/settings/',
  'admin/moderation/',
  'admin/reports/',
  'admin/terms/',
  'appeal/',
];

const WORDS = {
  fr: {
    main: 'Principal',
    menu: 'Menu',
    shortcuts: 'Raccourcis',
    home: 'Akoste, accueil',
    search: 'Rechercher',
    explore: 'Explorer',
    hostSection: ['Héberger', '#heberger'],
    assistants: 'Assistants IA',
    why: 'Pourquoi Akoste',
    whyLinks: [
      ['Le prix', '#prix'],
      ['Transparence', '#transparence'],
      ['Questions', '#faq'],
    ],
    install: "Installer l'app",
    becomeHost: 'Devenir hôte',
    signIn: 'Se connecter',
    signOut: 'Se déconnecter',
    myAccount: 'Mon compte',
    bell: 'Notifications',
    other: { lang: 'en', label: 'English' },
    tabs: { search: 'Rechercher', bookings: 'Réservations', messages: 'Messages', account: 'Compte' },
    entries: {
      account: 'Mon compte',
      bookings: 'Mes réservations',
      messages: 'Messages',
      notifications: 'Notifications',
      passport: 'Mon passeport',
      host: 'Mes annonces',
      experiences: 'Mes expériences',
      hotels: 'Mes établissements',
      payouts: 'Mes reversements',
      donate: 'Mes dons',
      admin: 'Administration',
    },
  },
  en: {
    main: 'Main',
    menu: 'Menu',
    shortcuts: 'Shortcuts',
    home: 'Akoste, home',
    search: 'Search',
    explore: 'Explore',
    hostSection: ['Host', '#host'],
    assistants: 'AI assistants',
    why: 'Why Akoste',
    whyLinks: [
      ['The price', '#price'],
      ['Transparency', '#transparency'],
      ['Questions', '#faq'],
    ],
    install: 'Install the app',
    becomeHost: 'Become a host',
    signIn: 'Sign in',
    signOut: 'Sign out',
    myAccount: 'My account',
    bell: 'Notifications',
    other: { lang: 'fr', label: 'Français' },
    tabs: { search: 'Search', bookings: 'Bookings', messages: 'Messages', account: 'Account' },
    entries: {
      account: 'My account',
      bookings: 'My bookings',
      messages: 'Messages',
      notifications: 'Notifications',
      passport: 'My passport',
      host: 'My listings',
      experiences: 'My experiences',
      hotels: 'My establishments',
      payouts: 'My payouts',
      donate: 'My donations',
      admin: 'Administration',
    },
  },
};

const ICONS = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  bookings: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M4 10h16"/>',
  messages:
    '<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-8.5L6 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V6.5A1.5 1.5 0 0 1 5 5z"/>',
  notifications: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  account: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.4-3.6 4.3-5.5 7.5-5.5s6.1 1.9 7.5 5.5"/>',
  passport: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><circle cx="12" cy="10.5" r="3"/><path d="M9 17h6"/>',
  host: '<path d="M4 11.5 12 4.5l8 7V20H4z"/><path d="M10 20v-5h4v5"/>',
  explore: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  experiences: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  hotels:
    '<rect x="5" y="3.5" width="14" height="17" rx="1.5"/><path d="M9 7.5h2M13 7.5h2M9 11.5h2M13 11.5h2M10.5 20.5v-4h3v4"/>',
  payouts:
    '<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5v5M17.5 9.5v5"/>',
  donate: '<path d="M12 19.5s-7-4.3-7-9.6A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7 2.3c0 5.3-7 9.6-7 9.6z"/>',
  admin: '<path d="M12 3.5 5.5 6v5c0 4.3 2.8 7.6 6.5 9.5 3.7-1.9 6.5-5.2 6.5-9.5V6z"/><path d="m9.2 12 2 2 3.8-3.8"/>',
  signout: '<path d="M14 4.5h4.5v15H14M10 8l-4 4 4 4M6 12h10"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  install: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14"/>',
};
const icon = (name, size = 20) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
const CHEVRON =
  '<svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * The account menu, in its order: the account page's shortcuts are the same list. `when` says who sees an entry (in: any
 * signed-in account; host: an account that lets homes; admin: an administrator). `current` lists the pages the entry is.
 */
const ACCOUNT = [
  { key: 'account', path: 'account/', when: 'in', current: ['account/'] },
  { key: 'bookings', path: 'bookings/', when: 'in', current: ['bookings/', 'invoice/', 'request/', 'host-bookings/'] },
  { key: 'messages', path: 'messages/', when: 'in', current: ['messages/'], unread: true },
  { key: 'notifications', path: 'notifications/', when: 'in', current: ['notifications/'], notices: true },
  { key: 'passport', path: 'passport/', when: 'in', current: ['passport/', 'passport-photo/'] },
  { key: 'host', path: 'host/', when: 'host', current: ['host/', 'photos/'] },
  { key: 'experiences', path: 'experiences/', when: 'in', current: ['experiences/'] },
  { key: 'hotels', path: 'hotels/', when: 'host', current: ['hotels/'] },
  { key: 'payouts', path: 'host/payouts/', when: 'host', current: ['host/payouts/'] },
  { key: 'donate', path: 'donate/', when: 'in', current: ['donate/'] },
  {
    key: 'admin',
    path: 'admin/verifications/',
    when: 'admin',
    current: [
      'admin/verifications/',
      'admin/acting/',
      'admin/messages/',
      'admin/settings/',
      'admin/moderation/',
      'admin/reports/',
      'admin/terms/',
      'approvals/',
    ],
  },
];
const entry = key => ACCOUNT.find(e => e.key === key);
/** The pages the « Explorer » link is: the search of experiences and an experience's page. */
const EXPLORE = ['explore/', 'experience/'];
const TABS = [
  { key: 'search', path: 'search/', current: ['search/', 'listing/', 'room/', 'h/', 'explore/', 'experience/'] },
  { key: 'bookings', ...pick(entry('bookings')) },
  { key: 'messages', ...pick(entry('messages')) },
  {
    key: 'account',
    path: 'account/',
    current: ACCOUNT.filter(e => !['bookings', 'messages'].includes(e.key)).flatMap(e => e.current),
  },
];
function pick({ path, current, unread }) {
  return { path, current, unread };
}

const escape = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Where a page is, and the paths it writes from there. */
function place(lang, page) {
  const depth = page.split('/').filter(Boolean).length;
  const up = '../'.repeat(depth);
  const home = page === '';
  return {
    lang,
    page,
    home,
    up,
    site: up + (lang === 'en' ? '../' : ''),
    file: join(SITE, lang === 'en' ? 'en' : '', page, 'index.html'),
    other: lang === 'en' ? up + '../' + page : up + 'en/' + page,
    homeHref: home ? '#top' : up || './',
    anchor: hash => (home ? hash : (up || './') + hash),
  };
}

const current = (where, pages) => (pages.includes(where.page) ? ' aria-current="page"' : '');

/** One entry of the account menu (or of its copy in the mobile menu), a link with its icon. */
function accountLink(where, e, { id } = {}) {
  const w = WORDS[where.lang];
  const extra = (e.unread ? ' data-unread' : '') + (e.notices ? ' data-notices' : '') + (id ? ` id="${id}"` : '');
  return `<a href="${where.up}${e.path}" data-nav-keep data-when="${e.when}"${current(where, e.current)}${extra}>${icon(e.key)}<span>${w.entries[e.key]}</span></a>`;
}

function header(where, { lockup, install }) {
  const w = WORDS[where.lang];
  const i = '  ';
  const search = `<a href="${where.up}search/" data-nav-keep${current(where, ['search/', 'listing/', 'room/', 'h/'])}>${w.search}</a>`;
  const explore = `<a href="${where.up}explore/" data-nav-keep${current(where, EXPLORE)}>${w.explore}</a>`;
  const signedNav = ['bookings', 'messages', 'host'].map(key => {
    const e = entry(key);
    return `<a href="${where.up}${e.path}" data-nav-keep data-when="${e.when}"${current(where, e.current)}${e.unread ? ' data-unread' : ''}>${w.entries[key]}</a>`;
  });
  const why = w.whyLinks.map(([label, hash]) => `<a href="${escape(where.anchor(hash))}">${label}</a>`);
  const otherLang = `href="${where.other}" lang="${w.other.lang}" hreflang="${w.other.lang}"`;
  const lines = [
    `<!-- nav:start: written by yarn nav:apply from nav/nav.mjs, never by hand -->`,
    `<script src="${where.site}nav.js"></script>`,
    `<header class="bar" data-root="${where.up || './'}">`,
    `${i}<div class="wrap">`,
    `${i}${i}<a class="brand" href="${where.homeHref}" aria-label="${w.home}">`,
    `${i}${i}${i}${lockup}`,
    `${i}${i}</a>`,
    `${i}${i}<nav class="nav" aria-label="${w.main}">`,
    `${i}${i}${i}${search}`,
    `${i}${i}${i}${explore}`,
    ...signedNav.map(link => `${i}${i}${i}${link}`),
    `${i}${i}${i}<a href="${escape(where.anchor(w.hostSection[1]))}" data-when="out">${w.hostSection[0]}</a>`,
    `${i}${i}${i}<a href="${where.up}connect/" data-when="out">${w.assistants}</a>`,
    `${i}${i}${i}<div class="nav-more" data-when="out">`,
    `${i}${i}${i}${i}<button type="button" class="nav-more-btn" aria-expanded="false" aria-controls="nav-more">${w.why} ${CHEVRON}</button>`,
    `${i}${i}${i}${i}<div class="nav-menu" id="nav-more" hidden>`,
    ...why.map(link => `${i}${i}${i}${i}${i}${link}`),
    `${i}${i}${i}${i}</div>`,
    `${i}${i}${i}</div>`,
    `${i}${i}</nav>`,
    `${i}${i}<div class="bar-actions">`,
    ...(install
      ? [
          `${i}${i}${i}<button type="button" class="pill-btn install-btn" data-install aria-label="${escape(w.install)}">${icon('install', 18)}<span>${w.install}</span></button>`,
        ]
      : []),
    `${i}${i}${i}<a class="lang-link" id="other-lang" ${otherLang}>${w.other.label}</a>`,
    `${i}${i}${i}<a class="pill-btn become-host" href="${where.up}signup/?role=host" data-when="out">${w.becomeHost}</a>`,
    `${i}${i}${i}<a class="pill-btn primary" href="${where.up}login/" data-nav-keep data-when="out">${w.signIn}</a>`,
    `${i}${i}${i}<a class="bell-link" href="${where.up}notifications/" data-nav-keep data-when="in" data-notices aria-label="${w.bell}"${current(where, ['notifications/'])}>${icon('notifications')}</a>`,
    `${i}${i}${i}<div class="account" data-when="in">`,
    `${i}${i}${i}${i}<button type="button" class="account-btn" aria-expanded="false" aria-controls="account-menu"><span class="avatar">${icon('account', 18)}</span><span>${w.myAccount}</span> ${CHEVRON}</button>`,
    `${i}${i}${i}${i}<div class="nav-menu account-menu" id="account-menu" hidden>`,
    ...ACCOUNT.map(e => `${i}${i}${i}${i}${i}${accountLink(where, e)}`),
    `${i}${i}${i}${i}${i}<button type="button" id="signout" data-signout>${icon('signout')}<span>${w.signOut}</span></button>`,
    `${i}${i}${i}${i}</div>`,
    `${i}${i}${i}</div>`,
    `${i}${i}${i}<button type="button" class="menu-btn" aria-expanded="false" aria-controls="nav-panel" aria-label="${w.menu}">${icon('menu', 22)}</button>`,
    `${i}${i}</div>`,
    `${i}</div>`,
    `${i}<nav class="nav-panel" id="nav-panel" aria-label="${w.menu}" hidden>`,
    `${i}${i}<div class="wrap">`,
    `${i}${i}${i}<div class="panel-group">`,
    `${i}${i}${i}${i}<a href="${where.up}search/" data-nav-keep${current(where, ['search/', 'listing/', 'room/', 'h/'])}>${icon('search')}<span>${w.search}</span></a>`,
    `${i}${i}${i}${i}<a href="${where.up}explore/" data-nav-keep${current(where, EXPLORE)}>${icon('explore')}<span>${w.explore}</span></a>`,
    `${i}${i}${i}${i}<a href="${escape(where.anchor(w.hostSection[1]))}" data-when="out">${icon('host')}<span>${w.hostSection[0]}</span></a>`,
    `${i}${i}${i}${i}<a href="${where.up}connect/" data-when="out">${icon('messages')}<span>${w.assistants}</span></a>`,
    `${i}${i}${i}</div>`,
    `${i}${i}${i}<div class="panel-group" data-when="out">`,
    `${i}${i}${i}${i}<p class="panel-title">${w.why}</p>`,
    ...why.map(link => `${i}${i}${i}${i}${link}`),
    `${i}${i}${i}</div>`,
    `${i}${i}${i}<div class="panel-group" data-when="in">`,
    `${i}${i}${i}${i}<p class="panel-title">${w.myAccount}</p>`,
    ...ACCOUNT.map(e => `${i}${i}${i}${i}${accountLink(where, e)}`),
    `${i}${i}${i}</div>`,
    `${i}${i}${i}<div class="panel-foot">`,
    `${i}${i}${i}${i}<a class="lang-link" data-other-lang ${otherLang}>${w.other.label}</a>`,
    `${i}${i}${i}${i}<a class="pill-btn" href="${where.up}signup/?role=host" data-when="out">${w.becomeHost}</a>`,
    `${i}${i}${i}${i}<a class="pill-btn primary" href="${where.up}login/" data-nav-keep data-when="out">${w.signIn}</a>`,
    `${i}${i}${i}${i}<button type="button" class="pill-btn" data-signout data-when="in">${icon('signout', 18)}<span>${w.signOut}</span></button>`,
    `${i}${i}${i}</div>`,
    `${i}${i}</div>`,
    `${i}</nav>`,
    `</header>`,
    `<nav class="tabbar" aria-label="${w.shortcuts}" data-when="in">`,
    ...TABS.map(
      t =>
        `${i}<a href="${where.up}${t.path}" data-nav-keep${current(where, t.current)}${t.unread ? ' data-unread' : ''}>${t.key === 'account' ? `<span class="avatar">${icon('account', 18)}</span>` : icon(t.key, 22)}<span>${w.tabs[t.key]}</span></a>`,
    ),
    `</nav>`,
    `<!-- nav:end -->`,
  ];
  return lines;
}

/** The account page's shortcuts: the account menu's entries, in its order and under its names. */
function shortcuts(where) {
  const w = WORDS[where.lang];
  return [
    `<!-- nav:account:start: written by yarn nav:apply from nav/nav.mjs, never by hand -->`,
    `<nav class="account-shortcuts" aria-label="${w.myAccount}">`,
    ...ACCOUNT.filter(e => e.key !== 'account').map(e => `  ${accountLink(where, e)}`),
    `  <button type="button" data-signout>${icon('signout')}<span>${w.signOut}</span></button>`,
    `</nav>`,
    `<!-- nav:account:end -->`,
  ];
}

const LOCKUP = /<svg data-brand="lockup"[^>]*>[\s\S]*?<\/svg>/;
const BLOCK = /<!-- nav:start[\s\S]*?<!-- nav:end -->/;
const OLD = /<header class="bar">[\s\S]*?<\/header>/;
const ACCOUNT_BLOCK = /<!-- nav:account:start[\s\S]*?<!-- nav:account:end -->/;
const ACCOUNT_OLD = /<div class="actions" style="margin:-4px 0 6px">[\s\S]*?<\/div>/;

/** Writes the lines at the indentation of the place they replace. */
function indented(text, match, lines) {
  const start = text.lastIndexOf('\n', match.index) + 1;
  const pad = /^[ \t]*/.exec(text.slice(start))[0];
  return text.slice(0, match.index) + lines.join('\n' + pad) + text.slice(match.index + match[0].length);
}

/** The page as this file writes it. */
function render(where) {
  const text = readFileSync(where.file, 'utf8');
  const found = BLOCK.exec(text) || OLD.exec(text);
  if (!found) throw new Error(`${where.file}: no header to write (neither the nav block nor a <header class="bar">)`);
  const lockup = LOCKUP.exec(found[0]);
  if (!lockup) throw new Error(`${where.file}: the header has no lockup`);
  const install = /\binstall\.js\b/.test(text);
  let next = indented(text, found, header(where, { lockup: lockup[0], install }));
  if (where.page === 'account/') {
    const row = ACCOUNT_BLOCK.exec(next) || ACCOUNT_OLD.exec(next);
    if (!row) throw new Error(`${where.file}: no account shortcuts to write`);
    next = indented(next, row, shortcuts(where));
  }
  return { text, next };
}

const mode = process.argv[2];
if (mode !== 'apply' && mode !== 'check') {
  complain('usage: node nav/nav.mjs apply|check');
  process.exit(2);
}
let stale = 0;
for (const lang of ['fr', 'en']) {
  for (const page of PAGES) {
    const where = place(lang, page);
    const { text, next } = render(where);
    if (text === next) continue;
    const name = where.file.slice(ROOT.length + 1);
    if (mode === 'apply') {
      writeFileSync(where.file, next);
      say(`wrote ${name}`);
    } else {
      complain(`${name}: its navigation is not the one nav/nav.mjs writes; run yarn nav:apply`);
      stale += 1;
    }
  }
}
if (stale) process.exit(1);
if (mode === 'check') say(`nav: ${PAGES.length * 2} pages carry the navigation nav/nav.mjs writes`);
