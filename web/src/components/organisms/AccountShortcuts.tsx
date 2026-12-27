import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';

import { lang, S } from '@web/lib/akoste';

type Shortcut = {
  href: string;
  when: 'in' | 'host' | 'admin';
  count?: 'unread' | 'notices';
  icon: ComponentChildren;
  /** The space it belongs to (ADR 235), under whose heading it stands for an account that lets homes. */
  group?: 'traveller' | 'host';
  fr: string;
  en: string;
};

const GROUPS = { traveller: { fr: 'Voyageur', en: 'Traveller' }, host: { fr: 'Hôte', en: 'Host' } };

/** The shortcuts of the account page, as nav/nav.mjs writes them in the site's page: the account menu, less the page itself. */
const SHORTCUTS: Shortcut[] = [
  {
    href: '../messages/',
    when: 'in',
    count: 'unread',
    icon: (
      <path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-8.5L6 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V6.5A1.5 1.5 0 0 1 5 5z" />
    ),
    fr: 'Messages',
    en: 'Messages',
  },
  {
    href: '../notifications/',
    when: 'in',
    count: 'notices',
    icon: (
      <>
        <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />
        <path d="M10 20.5a2 2 0 0 0 4 0" />
      </>
    ),
    fr: 'Notifications',
    en: 'Notifications',
  },
  {
    href: '../today/',
    group: 'traveller',
    when: 'in',
    icon: (
      <>
        <rect x="4" y="7" width="16" height="12.5" rx="2.5" />
        <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4 12.5h16" />
      </>
    ),
    fr: 'Mon voyage',
    en: 'My trip',
  },
  {
    href: '../bookings/',
    group: 'traveller',
    when: 'in',
    icon: (
      <>
        <rect x="4" y="5" width="16" height="15" rx="2.5" />
        <path d="M8 3v4M16 3v4M4 10h16" />
      </>
    ),
    fr: 'Mes réservations',
    en: 'My bookings',
  },
  {
    href: '../trips/',
    group: 'traveller',
    when: 'in',
    icon: (
      <>
        <path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6z" />
        <path d="M9 4v14M15 6v14" />
      </>
    ),
    fr: 'Mes voyages',
    en: 'My trips',
  },
  {
    href: '../calendar/',
    group: 'traveller',
    when: 'in',
    icon: (
      <>
        <rect x="4" y="5" width="16" height="15" rx="2.5" />
        <path d="M8 3v4M16 3v4M4 10h16M8 14h2M12 14h2M8 17h2" />
      </>
    ),
    fr: 'Mon calendrier',
    en: 'My calendar',
  },
  {
    href: '../passport/',
    group: 'traveller',
    when: 'in',
    icon: (
      <>
        <rect x="5" y="3" width="14" height="18" rx="2.5" />
        <circle cx="12" cy="10.5" r="3" />
        <path d="M9 17h6" />
      </>
    ),
    fr: 'Mon passeport',
    en: 'My passport',
  },
  {
    href: '../donate/',
    group: 'traveller',
    when: 'in',
    icon: <path d="M12 19.5s-7-4.3-7-9.6A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7 2.3c0 5.3-7 9.6-7 9.6z" />,
    fr: 'Mes dons',
    en: 'My donations',
  },
  {
    href: '../host/today/',
    group: 'host',
    when: 'host',
    icon: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" />
      </>
    ),
    fr: 'Aujourd’hui',
    en: 'Today',
  },
  {
    href: '../host-bookings/',
    when: 'host',
    group: 'host',
    icon: (
      <>
        <rect x="4" y="5" width="16" height="15" rx="2.5" />
        <path d="M8 3v4M16 3v4M4 10h16" />
        <path d="m9 15 2 2 4-4" />
      </>
    ),
    fr: 'Réservations reçues',
    en: 'Bookings received',
  },
  {
    href: '../host/',
    group: 'host',
    when: 'host',
    icon: (
      <>
        <path d="M4 11.5 12 4.5l8 7V20H4z" />
        <path d="M10 20v-5h4v5" />
      </>
    ),
    fr: 'Mes annonces',
    en: 'My listings',
  },
  {
    href: '../hotels/',
    group: 'host',
    when: 'host',
    icon: (
      <>
        <rect x="5" y="3.5" width="14" height="17" rx="1.5" />
        <path d="M9 7.5h2M13 7.5h2M9 11.5h2M13 11.5h2M10.5 20.5v-4h3v4" />
      </>
    ),
    fr: 'Mes établissements',
    en: 'My establishments',
  },
  {
    href: '../host/payouts/',
    group: 'host',
    when: 'host',
    icon: (
      <>
        <rect x="3" y="6" width="18" height="12" rx="2.5" />
        <circle cx="12" cy="12" r="2.6" />
        <path d="M6.5 9.5v5M17.5 9.5v5" />
      </>
    ),
    fr: 'Mes reversements',
    en: 'My payouts',
  },
  {
    href: '../admin/verifications/',
    when: 'admin',
    icon: (
      <>
        <path d="M12 3.5 5.5 6v5c0 4.3 2.8 7.6 6.5 9.5 3.7-1.9 6.5-5.2 6.5-9.5V6z" />
        <path d="m9.2 12 2 2 3.8-3.8" />
      </>
    ),
    fr: 'Administration',
    en: 'Administration',
  },
];

function Icon({ children }: { children: ComponentChildren }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      {children}
    </svg>
  );
}

/** A link of the bar keeps what the URL kept (`?api=` on a local try), as nav.js writes it on the site's own links. */
const kept = (href: string) => (S().keep && !href.includes('?api=') ? href + S().keep : href);

/**
 * The account page's shortcuts (`.account-shortcuts`), drawn after the site's nav.js has wired the page: what it does to the
 * site's own shortcuts is done here — the links keep `?api=`, signing out forgets the session and goes home, and the counts of the
 * messages and the notifications are read again (api.js, `akoste:unread-changed`).
 */
export function AccountShortcuts() {
  const en = lang() === 'en';
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('akoste:unread-changed'));
  }, []);
  const signOut = () => {
    S().token.clear();
    try {
      localStorage.removeItem('akoste.nav');
    } catch {
      /* nothing kept */
    }
    location.href = (document.querySelector('header.bar[data-root]')?.getAttribute('data-root') ?? '../') + S().keep;
  };
  return (
    <nav class="account-shortcuts" aria-label={en ? 'My account' : 'Mon compte'}>
      {SHORTCUTS.map((s, n) => [
        s.group && SHORTCUTS[n - 1]?.group !== s.group ? (
          <p key={s.group} class="menu-group" data-when="host">
            {en ? GROUPS[s.group].en : GROUPS[s.group].fr}
          </p>
        ) : null,
        <a
          key={s.href}
          href={kept(s.href)}
          data-nav-keep=""
          data-when={s.when}
          data-unread={s.count === 'unread' ? '' : undefined}
          data-notices={s.count === 'notices' ? '' : undefined}
        >
          <Icon>{s.icon}</Icon>
          <span>{en ? s.en : s.fr}</span>
        </a>,
      ])}
      <button type="button" data-signout="" onClick={signOut}>
        <Icon>
          <path d="M14 4.5h4.5v15H14M10 8l-4 4 4 4M6 12h10" />
        </Icon>
        <span>{en ? 'Sign out' : 'Se déconnecter'}</span>
      </button>
    </nav>
  );
}
