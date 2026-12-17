// My payouts, for a host (the payouts-page storm, ADR 148): the payout account at the provider, opened on a button
// (POST /hosts/me/payout-account) and read with its state (GET /hosts/me/payout-account); its onboarding and its management in
// this page, with Stripe Connect's embedded components loaded from the session the API asks of Stripe at each visit
// (GET /hosts/me/payout-account/session), or the provider's onboarding link when it has no components; the schedule
// (GET and PUT /hosts/me/payout-schedule); and the payouts Akoste made, with what the host owes Akoste (GET /hosts/me/payouts). The page decides nothing:
// every state and refusal is the API's, in the page's words. Stripe's components ask the host to sign in to Stripe where they
// need it, in a window of Stripe's own.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy, reason } = S.page({ T, alertBox, loginHref: T.loginHref });
  const esc = S.esc;
  const account = document.getElementById('account');
  const provider = document.getElementById('provider');
  const schedule = document.getElementById('schedule');
  const payouts = document.getElementById('payouts');
  // The colours of a state, borrowed from the bookings' pills: done, waiting, refused.
  const tone = {
    enabled: 'pay-paid',
    paid: 'pay-paid',
    pending: 'pay-pending',
    disabled: 'ver-refused',
    failed: 'ver-refused',
  };

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  const here = location.pathname + location.search + location.hash;
  const login = T.loginHref + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here);
  if (!auth) return void (location.href = login);
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  load();

  async function load() {
    account.innerHTML = `<p class="muted">${T.loading}</p>`;
    provider.innerHTML = '';
    schedule.hidden = payouts.hidden = true;
    const r = await S.call('/hosts/me/payout-account', { auth });
    if (r.status === 401) return (S.token.clear(), (location.href = login));
    if (r.status === 403)
      return void (account.innerHTML = `<div class="empty"><p>${T.notAHost}</p><a class="pill-btn primary" href="${T.signupHref}">${T.becomeHost}</a></div>`);
    if (r.status === 404) return notOpened();
    if (r.status !== 200) return void (account.innerHTML = `<p class="alert error">${esc(failure(r))}</p>`);
    opened(r.data);
  }

  // No account yet: nothing is opened at the provider until the host asks for it.
  function notOpened() {
    account.innerHTML = `<p>${T.why}</p><button type="button" class="pill-btn primary" id="open">${T.open}</button>`;
    const button = document.getElementById('open');
    button.addEventListener('click', () =>
      busy(button, async () => {
        hide();
        const outcome = await command('/hosts/me/payout-account', { auth });
        if (outcome) load();
      }),
    );
  }

  function opened(view) {
    account.innerHTML = `<p><span class="pill ${tone[view.status] || ''}">${esc(T.status[view.status] || view.status)}</span> ${esc(T.statusNote[view.status] || '')}</p>`;
    session(view);
    readSchedule();
    readPayouts();
  }

  // The provider's form in this page: the onboarding while the account is pending, its management once it is enabled.
  async function session(view) {
    provider.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/hosts/me/payout-account/session', { auth });
    if (r.status !== 200) return void (provider.innerHTML = `<p class="alert error">${esc(failure(r))}</p>`);
    if (r.data.kind === 'link') {
      const url = S.followable(r.data.url);
      provider.innerHTML =
        view.status !== 'pending'
          ? ''
          : url
            ? `<p>${T.linkNote}</p><a class="pill-btn primary" href="${esc(url)}">${T.complete}</a>`
            : `<p class="alert error">${esc(T.network)}</p>`;
      return;
    }
    embedded(r.data, view);
  }

  function embedded(first, view) {
    provider.innerHTML = `<p class="muted">${T.loading}</p>`;
    let secret = first.clientSecret;
    // The first secret serves once; each later one (an expired session, a reload of a component) is a new session.
    const fetchClientSecret = async () => {
      if (secret) {
        const once = secret;
        secret = null;
        return once;
      }
      const r = await S.call('/hosts/me/payout-account/session', { auth });
      if (r.status !== 200 || r.data.kind !== 'embedded') throw new Error(failure(r));
      return r.data.clientSecret;
    };
    connectJs()
      .then(StripeConnect => {
        const connect = StripeConnect.init({
          publishableKey: first.publishableKey,
          fetchClientSecret,
          locale: T.stripeLocale,
          appearance: appearance(),
          // Akoste's own typefaces, from the site: Stripe draws in a frame of its own, which loads them from this sheet.
          fonts: [{ cssSrc: new URL('/fonts/fonts.css', location.origin).href }],
        });
        // The page follows the device's scheme, and so do Stripe's components, should it change while the page is open.
        // The page follows the device's scheme and width, and so do Stripe's components, should either change while it is open.
        for (const query of ['(prefers-color-scheme: dark)', PHONE]) {
          window.matchMedia?.(query).addEventListener?.('change', () => {
            if (connect.update) connect.update({ appearance: appearance() });
          });
        }
        provider.innerHTML = '';
        const wanted =
          view.status === 'pending' ? ['account_onboarding'] : ['notification_banner', 'account_management', 'payouts'];
        const shown = wanted.filter(name => first.components.includes(name));
        if (!shown.length && first.components.includes('account_onboarding')) shown.push('account_onboarding');
        for (const name of shown) {
          // Stripe's notices show only when it has one: no card around them, so that none leaves an empty one.
          const section = document.createElement(name === 'notification_banner' ? 'div' : 'section');
          section.className = name === 'notification_banner' ? 'provider-notices' : 'auth-card provider-part';
          if (T.parts[name]) section.innerHTML = `<h2>${T.parts[name]}</h2>`;
          const element = connect.create(name.replace(/_/g, '-'));
          // Leaving the onboarding: the provider says by its webhook whether the account is enabled; the page reads it again.
          if (name === 'account_onboarding') element.setOnExit(() => load());
          section.appendChild(element);
          provider.appendChild(section);
        }
      })
      .catch(() => (provider.innerHTML = `<p class="alert error">${T.providerUnreachable}</p>`));
  }

  // Stripe's components draw in the page's own colours (home.css), read in the scheme the page is shown in: their default text is
  // dark, and on the dark scheme it could hardly be read. They sit on the page itself, not in a card (account.css): their
  // background is the page's, and the blocks they draw take the cards' corners, so that no box stands inside another.
  // The fallbacks are the light scheme's.
  function appearance() {
    const css = getComputedStyle(document.documentElement);
    const color = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    const teal = color('--teal', '#1b4a61');
    return {
      variables: {
        fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
        colorPrimary: teal,
        colorBackground: color('--bg', '#f3efe6'),
        colorText: color('--ink', '#0b2433'),
        colorSecondaryText: color('--muted', '#3d5562'),
        colorBorder: color('--line', '#e2dccf'),
        buttonPrimaryColorBackground: teal,
        buttonPrimaryColorBorder: teal,
        buttonPrimaryColorText: color('--on-teal', '#ffffff'),
        buttonSecondaryColorBackground: color('--surface', '#ffffff'),
        buttonSecondaryColorBorder: color('--line', '#e2dccf'),
        buttonSecondaryColorText: color('--ink', '#0b2433'),
        borderRadius: '14px',
        buttonBorderRadius: '999px',
        formBorderRadius: '10px',
        badgeBorderRadius: '999px',
        overlayBorderRadius: '18px',
        // On a phone, the same components a size smaller and closer together, so that each block and its button fit the card.
        ...(window.matchMedia?.(PHONE).matches ? COMPACT : {}),
      },
    };
  }

  // A phone, as account.css draws it with less padding in the card; the compact sizes are Stripe's own appearance variables.
  const PHONE = '(max-width: 480px)';
  const COMPACT = {
    fontSizeBase: '14px',
    buttonLabelFontSize: '13px',
    buttonPaddingX: '10px',
    buttonPaddingY: '6px',
    spacingUnit: '6px',
    inputFieldPaddingX: '10px',
    inputFieldPaddingY: '8px',
  };

  // Stripe's Connect.js, from Stripe, once: it lends the page `window.StripeConnect`.
  let connectJsLoading = null;
  function connectJs() {
    if (window.StripeConnect && window.StripeConnect.init) return Promise.resolve(window.StripeConnect);
    connectJsLoading ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://connect-js.stripe.com/v1.0/connect.js';
      script.async = true;
      script.onload = () =>
        window.StripeConnect && window.StripeConnect.onLoad
          ? window.StripeConnect.onLoad(() => resolve(window.StripeConnect))
          : window.StripeConnect && window.StripeConnect.init
            ? resolve(window.StripeConnect)
            : reject(new Error('connect.js'));
      script.onerror = reject;
      document.head.appendChild(script);
    });
    return connectJsLoading;
  }

  async function readSchedule() {
    const r = await S.call('/hosts/me/payout-schedule', { auth });
    if (r.status !== 200) return;
    schedule.hidden = false;
    const days = Object.entries(T.weekdays)
      .map(
        ([value, label]) => `<option value="${value}"${r.data.weekday === value ? ' selected' : ''}>${label}</option>`,
      )
      .join('');
    schedule.innerHTML = `<h2>${T.scheduleTitle}</h2><p class="muted small">${T.scheduleNote}</p><form id="schedule-form"><label class="radio"><input type="radio" name="schedule" value="daily"${r.data.schedule === 'daily' ? ' checked' : ''} /> ${T.daily}</label><label class="radio"><input type="radio" name="schedule" value="weekly"${r.data.schedule === 'weekly' ? ' checked' : ''} /> ${T.weekly}</label><label>${T.weekday} <select name="weekday">${days}</select></label><button type="submit" class="pill-btn">${T.save}</button></form>`;
    const form = document.getElementById('schedule-form');
    const weekday = form.elements.weekday;
    const sync = () => (weekday.disabled = form.elements.schedule.value !== 'weekly');
    form.addEventListener('change', sync);
    sync();
    form.addEventListener('submit', event => {
      event.preventDefault();
      busy(form.querySelector('button'), async () => {
        hide();
        const weekly = form.elements.schedule.value === 'weekly';
        const outcome = await command('/hosts/me/payout-schedule', {
          method: 'PUT',
          auth,
          body: { schedule: form.elements.schedule.value, weekday: weekly ? weekday.value : null },
        });
        if (outcome) show('success', T.saved);
      });
    });
  }

  async function readPayouts() {
    const r = await S.call('/hosts/me/payouts', { auth });
    if (r.status !== 200) return;
    payouts.hidden = false;
    const { items, debts } = r.data;
    const amount = p =>
      esc(S.money(p.amount, p.currency, T.locale)) +
      (p.deducted > 0
        ? `<br /><span class="muted small">${esc(T.deducted.replace('{amount}', S.money(p.deducted, p.currency, T.locale)))}</span>`
        : '');
    const rows = items
      .map(
        p =>
          `<tr><td>${esc(S.when(p.at, T.locale))}</td><td>${amount(p)}</td><td><span class="pill ${tone[p.status] || ''}">${esc(T.payoutStatus[p.status] || p.status)}</span></td><td class="small">${p.bookingIds.map(id => `<a href="${T.bookingsHref}${S.keep}#${encodeURIComponent(id)}">${esc(id.slice(0, 8))}</a>`).join(', ')}</td></tr>`,
      )
      .join('');
    payouts.innerHTML = `<h2>${T.payoutsTitle}</h2><p class="muted small">${T.payoutsNote}</p>${owing(debts)}${
      items.length
        ? `<table class="table"><thead><tr><th>${T.columns.at}</th><th>${T.columns.amount}</th><th>${T.columns.status}</th><th>${T.columns.bookings}</th></tr></thead><tbody>${rows}</tbody></table>`
        : `<p class="muted">${T.noPayouts}</p>`
    }`;
  }

  // What the host owes Akoste (ADR 161), said only when something is owed: a refund granted after a payout, deducted from the next
  // ones. Each currency is its own line, with the movements that made it.
  function owing(debts) {
    const owed = (debts || []).filter(debt => debt.owed > 0);
    if (!owed.length) return '';
    return `<div id="debts"><h3>${T.debtTitle}</h3><p class="muted small">${T.debtNote}</p>${owed
      .map(
        debt =>
          `<p class="alert notice">${esc(T.debtOwed.replace('{amount}', S.money(debt.owed, debt.currency, T.locale)))}</p><ul class="small">${debt.movements
            .map(
              m =>
                `<li>${esc(S.when(m.at, T.locale))} — ${esc(T.debtMovements[m.kind] || m.kind)}, ${esc(S.money(m.amount, debt.currency, T.locale))}${m.bookingId ? ` (<a href="${T.bookingsHref}${S.keep}#${encodeURIComponent(m.bookingId)}">${esc(m.bookingId.slice(0, 8))}</a>)` : ''}</li>`,
            )
            .join('')}</ul>`,
      )
      .join('')}</div>`;
  }

  // A refusal answered at once carries the rule's name; a page that cannot reach the API says so.
  function failure(r) {
    if (r.data && r.data.error) return reason(r.data.error);
    return T.network;
  }
})();
