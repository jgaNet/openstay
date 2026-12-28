// The site's navigation (nav/nav.mjs writes its markup in every page). Loaded first in the header, before it is drawn:
// it says on <html> whether someone is signed in, and whether the account lets homes or is an administrator's, from what
// the last visit learnt, so that the header is drawn once, in its final state. Then it asks the API again when that is
// old or was learnt for another session, and wires the menus: the menu of "why Akoste", the account menu and the mobile
// menu open and close on their button (aria-expanded), and close on Escape (the focus goes back to the button), on a
// click elsewhere or on a link followed. Signing out, from the account menu or the mobile menu, forgets the session and
// goes to the home page.
(() => {
  // What a browser kept under the site's former name (openstay.*) is taken up under Akoste's, once, so that no one
  // is signed out by the rename (the same lines open api.js and nav.js, whichever a page loads first).
  for (const area of ['localStorage', 'sessionStorage']) {
    try {
      const kept = window[area];
      for (const key of Object.keys(kept).filter(k => k.startsWith('openstay.'))) {
        const now = `akoste.${key.slice('openstay.'.length)}`;
        if (kept.getItem(now) === null) kept.setItem(now, kept.getItem(key));
        kept.removeItem(key);
      }
    } catch {
      /* a private window keeps nothing to take up */
    }
  }
  const root = document.documentElement;
  const TOKEN = 'akoste.token';
  const SEEN = 'akoste.nav';
  const SPACE = 'akoste.space';
  // The space the page is in (ADR 235): a traveller's or a host's, written on this script by nav/nav.mjs; none on a page
  // of both (the account, the messages), which shows the space the person was last in.
  const own = document.currentScript?.dataset.space || '';
  const store = {
    get: key => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* a private window keeps nothing: the header asks again on the next page */
      }
    },
    remove: key => {
      try {
        localStorage.removeItem(key);
      } catch {
        /* nothing kept */
      }
    },
  };
  const token = store.get(TOKEN);
  // What a visit learnt is kept with the end of the token it learnt it for, never the token itself.
  const mark = token ? token.slice(-12) : '';
  let seen = null;
  try {
    seen = JSON.parse(store.get(SEEN) || 'null');
  } catch {
    seen = null;
  }
  if (seen && seen.of !== mark) seen = null;
  // The space the switch chose (?space=) is the one kept; then a host who was last in their space and opens the home page is
  // sent on to their day: a host's home is their dashboard, a traveller's the search.
  const asked = new URLSearchParams(location.search).get('space');
  if (asked === 'traveller' || asked === 'host') store.set(SPACE, asked);
  else if (
    own === 'traveller' &&
    document.currentScript?.dataset.home === 'yes' &&
    seen?.host &&
    store.get(SPACE) === 'host'
  ) {
    location.replace(new URL('host/today/', location.href).href);
    return;
  }
  if (own) store.set(SPACE, own);
  const space = own || store.get(SPACE) || 'traveller';
  // The avatar: the passport's photo, made small, or else the first letter of the account's email; set as properties of
  // <html> that the bar's .avatar draws, so that it is there when the header is.
  const show = state => {
    root.classList.toggle('signed-in', !!state.in);
    root.classList.toggle('is-host', !!state.host);
    root.classList.toggle('is-admin', !!state.admin);
    // Only an account that lets homes has a host's space: anyone else is always in a traveller's.
    root.classList.toggle('space-host', !!state.host && space === 'host');
    root.classList.toggle('has-avatar-photo', !!state.photo);
    root.classList.toggle('has-avatar-initial', !!state.initial);
    if (state.photo) root.style.setProperty('--avatar-photo', `url("${state.photo}")`);
    else root.style.removeProperty('--avatar-photo');
    if (state.initial) root.style.setProperty('--avatar-initial', JSON.stringify(state.initial));
    else root.style.removeProperty('--avatar-initial');
  };
  show({ in: !!token, ...(seen || {}) });

  const params = new URLSearchParams(location.search);
  const meta = () => document.querySelector('meta[name="akoste-api"]');
  // ?api= is heard as api.js hears it: on a page served from this machine, an http(s) address; anywhere else, ignored.
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const override = (() => {
    const asked = params.get('api');
    if (!local || !asked) return '';
    try {
      return ['http:', 'https:'].includes(new URL(asked).protocol) ? asked : '';
    } catch {
      return '';
    }
  })();
  const keep = override ? '?api=' + encodeURIComponent(override) : '';
  // The page's own query, as the page in the other language carries it on: without an ?api= this page does not hear.
  const search = (() => {
    if (override || !params.has('api')) return location.search;
    const rest = new URLSearchParams(params);
    rest.delete('api');
    return rest.size ? '?' + rest : '';
  })();

  async function learn() {
    const api = (override || meta()?.content || '').replace(/\/$/, '');
    if (!token || !api) return;
    if (seen && Date.now() - seen.at < 10 * 60 * 1000) return;
    const ask = path =>
      fetch(api + path, { headers: { accept: 'application/json', authorization: 'Bearer ' + token } }).catch(
        () => null,
      );
    const me = await ask('/accounts/me');
    if (!me) return;
    if (me.status === 401) {
      store.remove(SEEN);
      return show({});
    }
    if (me.status !== 200) return;
    const account = await me.json().catch(() => ({}));
    const roles = account.roles || [];
    const admin = await ask('/admin/verification-requests');
    const initial = (account.email || '').trim().charAt(0).toUpperCase();
    const photo = await avatar(api, ask);
    const state = { of: mark, at: Date.now(), in: true, host: roles.includes('host'), admin: admin?.status === 200, initial, photo }; // prettier-ignore
    store.set(SEEN, JSON.stringify(state));
    show(state);
    // An administrator's badge counts the team's unread too (ADR 153): read it again once that is learnt.
    if (state.admin && !seen?.admin) window.dispatchEvent(new CustomEvent('akoste:unread-changed'));
  }

  /** The passport's photo as a small square picture (never at a public address: inline, or read with the token), or null. */
  async function avatar(api, ask) {
    try {
      const passport = await ask('/accounts/me/passport');
      if (!passport || passport.status !== 200) return null;
      const photo = (await passport.json()).photo;
      if (!photo) return null;
      let source = photo.dataUrl;
      if (!source && typeof photo.url === 'string' && photo.url.startsWith('/') && !photo.url.startsWith('//')) {
        const bytes = await ask(photo.url);
        if (!bytes || !bytes.ok) return null;
        source = URL.createObjectURL(await bytes.blob());
      }
      if (!source) return null;
      const image = new Image();
      image.src = source;
      await image.decode();
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 96;
      canvas
        .getContext('2d')
        .drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 96, 96);
      if (source.startsWith('blob:')) URL.revokeObjectURL(source);
      return canvas.toDataURL('image/jpeg', 0.82);
    } catch {
      return null;
    }
  }

  /** A button that opens and closes the element it controls. */
  function disclosure(button, others) {
    const menu = document.getElementById(button.getAttribute('aria-controls'));
    if (!menu) return null;
    const within = target => button.contains(target) || menu.contains(target);
    const set = open => {
      if (open) others().forEach(close => close !== set && close(false));
      button.setAttribute('aria-expanded', String(open));
      menu.hidden = !open;
      if (menu.id === 'nav-panel') root.classList.toggle('nav-open', open);
    };
    button.addEventListener('click', () => set(menu.hidden));
    menu.addEventListener('click', event => {
      if (event.target.closest('a')) set(false);
    });
    document.addEventListener('click', event => {
      if (!menu.hidden && !within(event.target)) set(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || menu.hidden) return;
      set(false);
      button.focus();
    });
    menu.addEventListener('focusout', event => {
      if (!menu.hidden && event.relatedTarget && !within(event.relatedTarget)) set(false);
    });
    return set;
  }

  /**
   * The footer's columns fold under their titles on a phone, where they would take a screen of their own: closed there, and opened
   * by a touch on a title; on a wider screen they are open and their titles are titles, not buttons.
   */
  function foldFooter() {
    const columns = [...document.querySelectorAll('.site-foot details.foot-col')];
    if (!columns.length || !window.matchMedia) return;
    const phone = window.matchMedia('(max-width: 640px)');
    const apply = () => {
      for (const column of columns) {
        column.open = !phone.matches;
        const title = column.querySelector('summary');
        if (phone.matches) title.removeAttribute('tabindex');
        else title.setAttribute('tabindex', '-1');
      }
    };
    for (const column of columns) {
      column.querySelector('summary').addEventListener('click', event => {
        if (!phone.matches) event.preventDefault();
      });
    }
    apply();
    phone.addEventListener('change', apply);
  }

  function wire() {
    foldFooter();
    const header = document.querySelector('header.bar[data-root]');
    if (!header) return;
    for (const link of document.querySelectorAll('[data-space-link]')) {
      if (link.dataset.spaceLink === space) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
    // Signed in, the logo goes back to one's own space, as an app's home: a host's day in a host's space, the traveller's
    // trip in a traveller's.
    const brand = header.querySelector('.brand');
    const onHome = brand?.getAttribute('href') === '#top';
    if (brand && root.classList.contains('space-host')) brand.setAttribute('href', `${header.dataset.root}host/today/`);
    else if (brand && root.classList.contains('signed-in')) brand.setAttribute('href', `${header.dataset.root}today/`);
    const closers = [];
    for (const button of header.querySelectorAll('.nav-more-btn, .account-btn, .menu-btn')) {
      const set = disclosure(button, () => closers);
      if (set) closers.push(set);
    }
    // The page in the other language is the same page: it keeps what the address asks (a listing, a booking, the stay
    // the page opens on), but for the home page, whose sections are named in each language.
    for (const link of document.querySelectorAll('#other-lang, [data-other-lang]')) {
      link.setAttribute('href', link.getAttribute('href') + search + (onHome ? '' : location.hash));
    }
    if (keep) {
      for (const link of document.querySelectorAll('[data-nav-keep]')) {
        if (!link.getAttribute('href').includes('?api=')) link.setAttribute('href', link.getAttribute('href') + keep);
      }
    }
    const home = header.getAttribute('data-root');
    for (const button of document.querySelectorAll('[data-signout]')) {
      button.addEventListener('click', () => {
        if (window.Akoste) window.Akoste.token.clear();
        else store.remove(TOKEN);
        store.remove(SEEN);
        location.href = home + keep;
      });
    }
    learn();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();
