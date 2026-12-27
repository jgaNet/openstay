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
 * admin), and web/static/nav.js sets the classes of <html> that show them (signed-in, is-host, is-admin) before the header is
 * drawn. The lockup inside the brand link is the page's own: brand/brand.mjs keeps it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SITE = join(ROOT, 'web', 'static');
const say = text => process.stdout.write(`${text}\n`);
const complain = text => process.stderr.write(`${text}\n`);

/** The pages that carry the header, by their folder under the language's root ('' is the home page). */
const PAGES = [
  '',
  'search/',
  'listing/',
  'room/',
  'h/',
  'request/',
  'review/',
  'bookings/',
  'today/',
  'trips/',
  'trips/join/',
  'calendar/',
  'invoice/',
  'messages/',
  'notifications/',
  'listing-history/',
  'approvals/',
  'account/',
  'passport/',
  'donate/',
  'host/',
  'host/today/',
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
  'admin/reports/',
  'admin/terms/',
  'admin/features/',
  'appeal/',
  'features/',
];

/**
 * The pages that had a header and a footer of their own, written by hand, with their own stylesheet (ADR 180): the first
 * apply takes their header away (keeping the links to their own sections as the page's table of contents) and puts the
 * common one in its place; from then on they are pages like the others.
 */
const LEGACY = [
  'privacy/',
  'terms/',
  'support/',
  'connect/',
  'developers/',
  'assistant/hosts/',
  'assistant/travellers/',
];
PAGES.push(...LEGACY);

const FOOTER_WORDS = {
  fr: {
    toc: 'Sur cette page',
    label: 'Pied de page',
    tagline:
      'Akoste. Open source, sans commission. Une plateforme faite pour couvrir ses coûts, pas pour maximiser ses profits.',
    columns: [
      [
        'Akoste',
        [
          ['Rechercher', 'search/'],
          ['Héberger', '#heberger'],
          ['Le prix', '#prix'],
          ['Faire un don', 'donate/'],
          ['Fonctionnalités réservées', 'features/'],
        ],
      ],
      [
        'Assistants IA',
        [
          ['Connecter votre IA', 'connect/'],
          ['L’assistant des hôtes', 'assistant/hosts/'],
          ['L’assistant des voyageurs', 'assistant/travellers/'],
          ['Développeurs', 'developers/'],
        ],
      ],
      [
        'Aide et légal',
        [
          ['Aide', 'support/'],
          ['Conditions', 'terms/'],
          ['Mentions légales', 'terms/#mentions-legales'],
          ['Confidentialité', 'privacy/'],
        ],
      ],
    ],
    install: 'Installer l’app',
    code: 'Le code',
    licence: 'Textes sous licence CC BY-SA 4.0, code sous AGPL-3.0.',
  },
  en: {
    toc: 'On this page',
    label: 'Footer',
    tagline: 'Akoste. Open source, no commission. A platform made to cover its costs, not to maximise its profits.',
    columns: [
      [
        'Akoste',
        [
          ['Search', 'search/'],
          ['Host', '#host'],
          ['The price', '#price'],
          ['Donate', 'donate/'],
          ['Reserved features', 'features/'],
        ],
      ],
      [
        'AI assistants',
        [
          ['Connect your AI', 'connect/'],
          ['The hosts’ assistant', 'assistant/hosts/'],
          ['The travellers’ assistant', 'assistant/travellers/'],
          ['Developers', 'developers/'],
        ],
      ],
      [
        'Help and legal',
        [
          ['Help', 'support/'],
          ['Terms', 'terms/'],
          ['Legal notice', 'terms/#mentions-legales'],
          ['Privacy', 'privacy/'],
        ],
      ],
    ],
    install: 'Install the app',
    code: 'The code',
    licence: 'Texts under CC BY-SA 4.0, code under AGPL-3.0.',
  },
};
const CODE = 'https://github.com/jgaNet/openstay';

const WORDS = {
  fr: {
    main: 'Principal',
    menu: 'Menu',
    shortcuts: 'Raccourcis',
    home: 'Akoste, accueil',
    search: 'Rechercher',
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
    tabs: {
      search: 'Rechercher',
      myTrip: 'Voyage',
      bookings: 'Réservations',
      today: 'Aujourd’hui',
      hostBookings: 'Réservations',
      host: 'Annonces',
      messages: 'Messages',
      account: 'Compte',
    },
    space: { label: 'Espace', traveller: 'Voyageur', host: 'Hôte' },
    // The host's links in the bar, short: the switch beside them says whose they are.
    bar: { today: 'Aujourd’hui', hostBookings: 'Réservations', host: 'Annonces', payouts: 'Reversements' },
    entries: {
      account: 'Mon compte',
      myTrip: 'Mon voyage',
      today: 'Aujourd’hui',
      hostBookings: 'Réservations reçues',
      bookings: 'Mes réservations',
      trips: 'Mes voyages',
      calendar: 'Mon calendrier',
      messages: 'Messages',
      notifications: 'Notifications',
      passport: 'Mon passeport',
      host: 'Mes annonces',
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
    tabs: {
      search: 'Search',
      myTrip: 'Trip',
      bookings: 'Bookings',
      today: 'Today',
      hostBookings: 'Bookings',
      host: 'Listings',
      messages: 'Messages',
      account: 'Account',
    },
    space: { label: 'Space', traveller: 'Traveller', host: 'Host' },
    bar: { today: 'Today', hostBookings: 'Bookings', host: 'Listings', payouts: 'Payouts' },
    entries: {
      account: 'My account',
      myTrip: 'My trip',
      today: 'Today',
      hostBookings: 'Bookings received',
      bookings: 'My bookings',
      trips: 'My trips',
      calendar: 'My calendar',
      messages: 'Messages',
      notifications: 'Notifications',
      passport: 'My passport',
      host: 'My listings',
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
  myTrip:
    '<rect x="4" y="7" width="16" height="12.5" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4 12.5h16"/>',
  trips: '<path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6z"/><path d="M9 4v14M15 6v14"/>',
  calendar:
    '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M4 10h16M8 14h2M12 14h2M8 17h2"/>',
  messages:
    '<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-8.5L6 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V6.5A1.5 1.5 0 0 1 5 5z"/>',
  notifications: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  account: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.4-3.6 4.3-5.5 7.5-5.5s6.1 1.9 7.5 5.5"/>',
  passport: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><circle cx="12" cy="10.5" r="3"/><path d="M9 17h6"/>',
  host: '<path d="M4 11.5 12 4.5l8 7V20H4z"/><path d="M10 20v-5h4v5"/>',
  today:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  hostBookings:
    '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="m9 15 2 2 4-4"/>',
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
 * The two spaces of the app (ADR 235): a traveller's (finding a place, their bookings, their trips) and a host's (the bookings
 * received, the listings, the payouts). A page belongs to one of them, or to both (the account, the messages, the notices, the
 * administration): there, the header shows the space the person was last in. Only an account that lets homes has the host's.
 */
const HOST_PAGES = [
  'host/',
  'host/today/',
  'host-bookings/',
  'host/payouts/',
  'hotels/',
  'photos/',
  'listing-history/',
];
const SHARED_PAGES = ['account/', 'messages/', 'notifications/', 'approvals/'];
const spaceOf = page =>
  HOST_PAGES.includes(page) ? 'host' : SHARED_PAGES.includes(page) || page.startsWith('admin/') ? '' : 'traveller';

/**
 * The account menu, in its order: the account page's shortcuts are the same list. `when` says who sees an entry (in: any
 * signed-in account; host: an account that lets homes; admin: an administrator). `current` lists the pages the entry is.
 * `group` puts it under the traveller's or the host's heading, which an account that lets homes sees.
 */
const ACCOUNT = [
  { key: 'account', path: 'account/', when: 'in', current: ['account/'] },
  { key: 'messages', path: 'messages/', when: 'in', current: ['messages/'], unread: true },
  { key: 'notifications', path: 'notifications/', when: 'in', current: ['notifications/'], notices: true },
  { key: 'myTrip', path: 'today/', when: 'in', group: 'traveller', current: ['today/'] },
  {
    key: 'bookings',
    path: 'bookings/',
    when: 'in',
    group: 'traveller',
    current: ['bookings/', 'invoice/', 'request/', 'review/'],
  },
  { key: 'trips', path: 'trips/', when: 'in', group: 'traveller', current: ['trips/', 'trips/join/'] },
  { key: 'calendar', path: 'calendar/', when: 'in', group: 'traveller', current: ['calendar/'] },
  { key: 'passport', path: 'passport/', when: 'in', group: 'traveller', current: ['passport/', 'passport-photo/'] },
  { key: 'donate', path: 'donate/', when: 'in', group: 'traveller', current: ['donate/'] },
  { key: 'today', path: 'host/today/', when: 'host', group: 'host', current: ['host/today/'] },
  { key: 'hostBookings', path: 'host-bookings/', when: 'host', group: 'host', current: ['host-bookings/'] },
  { key: 'host', path: 'host/', when: 'host', group: 'host', current: ['host/', 'photos/', 'listing-history/'] },
  { key: 'hotels', path: 'hotels/', when: 'host', group: 'host', current: ['hotels/'] },
  { key: 'payouts', path: 'host/payouts/', when: 'host', group: 'host', current: ['host/payouts/'] },
  {
    key: 'admin',
    path: 'admin/verifications/',
    when: 'admin',
    current: [
      'admin/verifications/',
      'admin/acting/',
      'admin/messages/',
      'admin/settings/',
      'admin/reports/',
      'admin/terms/',
      'admin/features/',
      'approvals/',
    ],
  },
];
const entry = key => ACCOUNT.find(e => e.key === key);
const SEARCH_PAGES = ['search/', 'listing/', 'room/', 'h/'];
/**
 * The shortcuts at the bottom of a phone, four in each space: a traveller's search, trip, bookings and messages; a host's day,
 * bookings received, listings and messages. The account is at the top, in the menu button's place (its avatar opens the menu):
 * five shortcuts did not fit a phone's width, and a traveller lost the search.
 */
const TABS = [
  { key: 'search', path: 'search/', current: SEARCH_PAGES, space: 'traveller' },
  { ...pick(entry('myTrip')), key: 'myTrip', space: 'traveller' },
  { ...pick(entry('bookings')), key: 'bookings', space: 'traveller' },
  { ...pick(entry('today')), key: 'today', space: 'host' },
  { ...pick(entry('hostBookings')), key: 'hostBookings', space: 'host' },
  { ...pick(entry('host')), key: 'host', space: 'host' },
  { key: 'messages', ...pick(entry('messages')) },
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

/** The account menu's entries, each group under its heading (which only an account that lets homes sees). */
function accountLinks(where, entries) {
  const w = WORDS[where.lang];
  return entries.flatMap((e, n) =>
    e.group && entries[n - 1]?.group !== e.group
      ? [`<p class="menu-group" data-when="host">${w.space[e.group]}</p>`, accountLink(where, e)]
      : [accountLink(where, e)],
  );
}

/**
 * The switch between the two spaces, for an account that lets homes: each side opens its space's home, the traveller's the
 * search on the home page and the host's their day, and says which space it chose (?space=), heard before the home page sends
 * a host on to their day. On a phone it stays in the bar, its two icons alone.
 */
function spaceSwitch(where, extra = '') {
  const w = WORDS[where.lang];
  const space = spaceOf(where.page);
  const side = (key, path, glyph) =>
    `<a href="${where.up}${path}?space=${key}" data-nav-keep data-space-link="${key}" aria-label="${w.space[key]}"${space === key ? ' aria-current="true"' : ''}>${icon(glyph, 18)}<span aria-hidden="true">${w.space[key]}</span></a>`;
  return `<div class="space-switch${extra}" data-when="host" role="group" aria-label="${w.space.label}">${side('traveller', '', 'myTrip')}${side('host', 'host/today/', 'host')}</div>`;
}

function header(where, { lockup, install }) {
  const w = WORDS[where.lang];
  const i = '  ';
  const search = `<a href="${where.up}search/" data-nav-keep data-space="traveller"${current(where, SEARCH_PAGES)}>${w.search}</a>`;
  // Signed in, the links of the space the page is in: a traveller's bookings and trips, or a host's day, bookings received
  // listings and payouts; the messages are both's.
  // The traveller's trip under way (today/) is in the account menu and the phone's shortcuts: one more link here would widen
  // the bar past a 1280px screen for an account that lets homes.
  const signedNav = [
    ['bookings', 'traveller'],
    ['trips', 'traveller'],
    ['today', 'host'],
    ['hostBookings', 'host'],
    ['host', 'host'],
    ['messages', ''],
  ].map(([key, space]) => {
    const e = entry(key);
    return `<a href="${where.up}${e.path}" data-nav-keep data-when="${e.when}"${space ? ` data-space="${space}"` : ''}${current(where, e.current)}${e.unread ? ' data-unread' : ''}>${w.bar[key] ?? w.entries[key]}</a>`;
  });
  const why = w.whyLinks.map(([label, hash]) => `<a href="${escape(where.anchor(hash))}">${label}</a>`);
  const otherLang = `href="${where.other}" lang="${w.other.lang}" hreflang="${w.other.lang}"`;
  const lines = [
    `<!-- nav:start: written by yarn nav:apply from nav/nav.mjs, never by hand -->`,
    `<script src="${where.site}nav.js" data-space="${spaceOf(where.page)}"${where.page === '' ? ' data-home="yes"' : ''}></script>`,
    `<header class="bar" data-root="${where.up || './'}">`,
    `${i}<div class="wrap">`,
    `${i}${i}<a class="brand" href="${where.homeHref}" aria-label="${w.home}">`,
    `${i}${i}${i}${lockup}`,
    `${i}${i}</a>`,
    `${i}${i}<nav class="nav" aria-label="${w.main}">`,
    `${i}${i}${i}${search}`,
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
    `${i}${i}${i}${spaceSwitch(where)}`,
    `${i}${i}${i}<a class="lang-link" id="other-lang" ${otherLang}>${w.other.label}</a>`,
    `${i}${i}${i}<a class="pill-btn become-host" href="${where.up}signup/?role=host" data-when="out">${w.becomeHost}</a>`,
    `${i}${i}${i}<a class="pill-btn primary" href="${where.up}login/" data-nav-keep data-when="out">${w.signIn}</a>`,
    `${i}${i}${i}<a class="bell-link" href="${where.up}notifications/" data-nav-keep data-when="in" data-notices aria-label="${w.bell}"${current(where, ['notifications/'])}>${icon('notifications')}</a>`,
    `${i}${i}${i}<div class="account" data-when="in">`,
    `${i}${i}${i}${i}<button type="button" class="account-btn" aria-expanded="false" aria-controls="account-menu"><span class="avatar">${icon('account', 18)}</span><span>${w.myAccount}</span> ${CHEVRON}</button>`,
    `${i}${i}${i}${i}<div class="nav-menu account-menu" id="account-menu" hidden>`,
    ...accountLinks(where, ACCOUNT).map(line => `${i}${i}${i}${i}${i}${line}`),
    `${i}${i}${i}${i}${i}<button type="button" id="signout" data-signout>${icon('signout')}<span>${w.signOut}</span></button>`,
    `${i}${i}${i}${i}</div>`,
    `${i}${i}${i}</div>`,
    `${i}${i}${i}<button type="button" class="menu-btn" aria-expanded="false" aria-controls="nav-panel"><span class="menu-icon" data-when="out">${icon('menu', 22)}</span><span class="avatar" data-when="in">${icon('account', 18)}</span><span class="menu-name" data-when="out">${w.menu}</span><span class="menu-name" data-when="in">${w.myAccount}</span></button>`,
    `${i}${i}</div>`,
    `${i}</div>`,
    `${i}<nav class="nav-panel" id="nav-panel" aria-label="${w.menu}" hidden>`,
    `${i}${i}<div class="wrap">`,
    `${i}${i}${i}${spaceSwitch(where, ' in-panel')}`,
    `${i}${i}${i}<div class="panel-group">`,
    `${i}${i}${i}${i}<a href="${where.up}search/" data-nav-keep data-space="traveller"${current(where, SEARCH_PAGES)}>${icon('search')}<span>${w.search}</span></a>`,
    `${i}${i}${i}${i}<a href="${escape(where.anchor(w.hostSection[1]))}" data-when="out">${icon('host')}<span>${w.hostSection[0]}</span></a>`,
    `${i}${i}${i}${i}<a href="${where.up}connect/" data-when="out">${icon('messages')}<span>${w.assistants}</span></a>`,
    `${i}${i}${i}</div>`,
    `${i}${i}${i}<div class="panel-group" data-when="out">`,
    `${i}${i}${i}${i}<p class="panel-title">${w.why}</p>`,
    ...why.map(link => `${i}${i}${i}${i}${link}`),
    `${i}${i}${i}</div>`,
    `${i}${i}${i}<div class="panel-group" data-when="in">`,
    `${i}${i}${i}${i}<p class="panel-title">${w.myAccount}</p>`,
    ...accountLinks(where, ACCOUNT).map(line => `${i}${i}${i}${i}${line}`),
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
        `${i}<a href="${where.up}${t.path}" data-nav-keep${t.space ? ` data-space="${t.space}"` : ''}${current(where, t.current)}${t.unread ? ' data-unread' : ''}>${t.key === 'account' ? `<span class="avatar">${icon('account', 18)}</span>` : icon(t.key, 22)}<span>${w.tabs[t.key]}</span></a>`,
    ),
    `</nav>`,
    `<!-- nav:end -->`,
  ];
  return lines;
}

/** The footer every page carries: the same columns of links, folded under their titles on a phone, the licence, the other language (ADR 180). */
function footer(where, { install }) {
  const w = WORDS[where.lang];
  const f = FOOTER_WORDS[where.lang];
  const i = '  ';
  const href = path => escape(path.startsWith('#') ? where.anchor(path) : (where.up || './') + path);
  const here = path => (path === where.page ? ' aria-current="page"' : '');
  return [
    `<!-- footer:start: written by yarn nav:apply from nav/nav.mjs, never by hand -->`,
    `<footer class="site-foot">`,
    `${i}<div class="wrap">`,
    `${i}${i}<p class="foot-tagline">${f.tagline}</p>`,
    `${i}${i}<nav class="foot-cols" aria-label="${f.label}">`,
    // Each column folds under its title on a phone (nav.js closes them there): open as written, so that every link shows
    // without the script.
    ...f.columns.flatMap(([title, links]) => [
      `${i}${i}${i}<details class="foot-col" open>`,
      `${i}${i}${i}${i}<summary class="foot-title">${title}</summary>`,
      ...links.map(([label, path]) => `${i}${i}${i}${i}<a href="${href(path)}"${here(path)}>${label}</a>`),
      `${i}${i}${i}</details>`,
    ]),
    `${i}${i}</nav>`,
    `${i}${i}<p class="foot-meta">`,
    `${i}${i}${i}<span>${f.licence}</span>`,
    `${i}${i}${i}<a href="${CODE}">${f.code}</a>`,
    `${i}${i}${i}<a href="${where.site}llms.txt">llms.txt</a>`,
    ...(install ? [`${i}${i}${i}<a href="#app" data-install>${f.install}</a>`] : []),
    `${i}${i}${i}<a href="${where.other}" lang="${w.other.lang}" hreflang="${w.other.lang}">${w.other.label}</a>`,
    `${i}${i}</p>`,
    `${i}</div>`,
    `</footer>`,
    `<!-- footer:end -->`,
  ];
}

/** The account page's shortcuts: the account menu's entries, in its order and under its names. */
function shortcuts(where) {
  const w = WORDS[where.lang];
  return [
    `<!-- nav:account:start: written by yarn nav:apply from nav/nav.mjs, never by hand -->`,
    `<nav class="account-shortcuts" aria-label="${w.myAccount}">`,
    ...accountLinks(
      where,
      ACCOUNT.filter(e => e.key !== 'account'),
    ).map(line => `  ${line}`),
    `  <button type="button" data-signout>${icon('signout')}<span>${w.signOut}</span></button>`,
    `</nav>`,
    `<!-- nav:account:end -->`,
  ];
}

const LOCKUP = /<svg data-brand="lockup"[^>]*>[\s\S]*?<\/svg>/;
const BLOCK = /<!-- nav:start[\s\S]*?<!-- nav:end -->/;
const OLD = /<header class="bar">[\s\S]*?<\/header>/;
const FOOTER_BLOCK = /<!-- footer:start[\s\S]*?<!-- footer:end -->/;
const FOOTER_OLD = /<footer\b(?![^>]*site-foot)[\s\S]*?<\/footer>/;
const TOP_HEADER = /<header class="top">[\s\S]*?<\/header>/;
const HERO_HEADER = /<header class="band hero">/;
const BODY = /<body[^>]*>/;
const STYLESHEET = /<link rel="stylesheet" href="[^"]*" \/>/g;
const MAIN_END = /<\/main>/;
const ACCOUNT_BLOCK = /<!-- nav:account:start[\s\S]*?<!-- nav:account:end -->/;
const ACCOUNT_OLD = /<div class="actions" style="margin:-4px 0 6px">[\s\S]*?<\/div>/;

/** Writes the lines at the indentation of the place they replace. */
function indented(text, match, lines) {
  const start = text.lastIndexOf('\n', match.index) + 1;
  const pad = /^[ \t]*/.exec(text.slice(start))[0];
  return text.slice(0, match.index) + lines.join('\n' + pad) + text.slice(match.index + match[0].length);
}

/** The page as this file writes it. */
/** The links of a header written by hand to the page's own sections (#…), kept as its table of contents. */
function toc(where, old) {
  const links = [...old.matchAll(/<a\b[^>]*href="(#[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].filter(
    ([, href]) => href !== '#top',
  );
  if (!links.length) return [];
  return [
    `<nav class="page-toc" aria-label="${FOOTER_WORDS[where.lang].toc}">`,
    ...links.map(([, href, label]) => `  <a href="${href}">${label.trim()}</a>`),
    `</nav>`,
  ];
}

/** Puts `lines` in place of `match`, or takes it away with its line when there are none. */
function replaced(text, match, lines) {
  if (lines.length) return indented(text, match, lines);
  const start = text.lastIndexOf('\n', match.index);
  return text.slice(0, start) + text.slice(match.index + match[0].length);
}

/** A page whose header was written by hand: its header taken away, the common one put after <body>. */
function fromLegacy(text, where) {
  const lockup = LOCKUP.exec(text);
  if (!lockup) throw new Error(`${where.file}: no lockup to carry into the header`);
  const lines = header(where, { lockup: lockup[0], install: false });
  let next = text;
  const old = TOP_HEADER.exec(next) || OLD.exec(next);
  if (old) next = replaced(next, old, toc(where, old[0]));
  else if (HERO_HEADER.test(next)) {
    // The hero keeps its title; the logo and the other language are the common header's.
    next = next.replace(/[ \t]*<a class="brand"[\s\S]*?<\/a>\n/, '');
    next = next.replace(/ · <a href="[^"]*" lang="(?:en|fr)" hreflang="(?:en|fr)">[^<]*<\/a>/, '');
  } else throw new Error(`${where.file}: neither the nav block nor a header this file knows how to take away`);
  const body = BODY.exec(next);
  const after = body.index + body[0].length;
  return next.slice(0, after) + '\n    ' + lines.join('\n    ') + next.slice(after);
}

/** The stylesheets the navigation needs: the fonts before the page's own, the navigation's after them. */
function withStyles(text, where) {
  const sheets = [...text.matchAll(STYLESHEET)];
  if (!sheets.length) throw new Error(`${where.file}: no stylesheet to put the navigation's after`);
  let next = text;
  const nav = `<link rel="stylesheet" href="${where.site}nav.css" />`;
  if (!next.includes(nav)) {
    const last = sheets.at(-1);
    const pad = /[ \t]*$/.exec(next.slice(0, last.index))[0];
    const at = last.index + last[0].length;
    next = next.slice(0, at) + '\n' + pad + nav + next.slice(at);
  }
  const fonts = `<link rel="stylesheet" href="${where.site}fonts/fonts.css" />`;
  if (!next.includes(fonts)) {
    const first = [...next.matchAll(STYLESHEET)][0];
    const pad = /[ \t]*$/.exec(next.slice(0, first.index))[0];
    next = next.slice(0, first.index) + fonts + '\n' + pad + next.slice(first.index);
  }
  return next;
}

function render(where) {
  const original = readFileSync(where.file, 'utf8');
  let text = original;
  if (!BLOCK.test(text) && LEGACY.includes(where.page)) text = fromLegacy(text, where);
  text = withStyles(text, where);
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
  return { text: original, next: withFooter(next, where) };
}

/** The footer in place of the page's own, or right after its main content. */
function withFooter(text, where) {
  const lines = footer(where, { install: /\binstall\.js\b/.test(text) });
  const found = FOOTER_BLOCK.exec(text) || FOOTER_OLD.exec(text);
  if (found) return indented(text, found, lines);
  const end = MAIN_END.exec(text);
  if (!end) throw new Error(`${where.file}: no footer and no </main> to put one after`);
  const start = text.lastIndexOf('\n', end.index) + 1;
  const pad = /^[ \t]*/.exec(text.slice(start))[0];
  const after = end.index + end[0].length;
  return text.slice(0, after) + '\n' + pad + lines.join('\n' + pad) + text.slice(after);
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
if (mode === 'check')
  say(`nav: ${PAGES.length * 2} pages carry the navigation nav/nav.mjs writes, its header and its footer`);
