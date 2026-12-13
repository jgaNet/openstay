// Supporting Port Ouvert (ADR 139): a donation once (POST /donations) or every month (POST /monthly-donations), paid on the
// provider's page the API answers (payUrl, read once the payment is opened); then the account's monthly donations
// (GET /monthly-donations/mine), each stopped (POST …/stop) or given a new amount from the next month (POST …/change-amount).
// The page decides nothing: every status and refusal is the API's, shown in the page's words.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({
    T,
    alertBox,
    loginHref: '../login/',
    onSignedOut: () => (location.href = loginHref()),
  });
  const esc = S.esc;
  const money = cents => S.money(cents, 'EUR', T.locale);
  const form = document.getElementById('form-give');
  const mine = document.getElementById('mine');
  const mineCard = document.getElementById('mine-card');
  const here = location.pathname;
  const loginHref = () => '../login/?next=' + encodeURIComponent(here) + S.keep.replace('?', '&');

  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));

  // The amount in euros as typed (a comma or a point), in cents; NaN when it is not a number. Whether it is enough is the API's.
  const cents = text => {
    const value = String(text || '')
      .trim()
      .replace(',', '.');
    return /^\d+(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : Number.NaN;
  };

  // The amount picked from the presets, or typed.
  form.querySelectorAll('[data-amount]').forEach(button =>
    button.addEventListener('click', () => {
      form.elements.amount.value = button.dataset.amount;
      form.elements.amount.focus();
    }),
  );
  const nameField = document.getElementById('name-field');
  const syncName = () => {
    nameField.hidden = !form.elements.public.checked;
    form.elements.name.required = form.elements.public.checked;
  };
  form.elements.public.addEventListener('change', syncName);
  syncName();
  const syncFrequency = () => {
    const monthly = form.elements.frequency.value === 'monthly';
    document.getElementById('give').textContent = monthly ? T.giveMonthly : T.giveOnce;
    document.getElementById('frequency-hint').textContent = monthly ? T.monthlyHint : T.onceHint;
  };
  form.querySelectorAll('input[name=frequency]').forEach(r => r.addEventListener('change', syncFrequency));
  syncFrequency();

  if (S.params.get('returned') !== null) show('ok', esc(T.thanks));

  if (!S.api) {
    show('notice', esc(T.prelaunch));
    form.querySelectorAll('button, input').forEach(b => (b.disabled = true));
    return;
  }
  const auth = S.token.get();
  if (!auth) {
    document.getElementById('signin').hidden = false;
    document.getElementById('signin-link').setAttribute('href', loginHref());
  } else {
    document.getElementById('signout').hidden = false;
    document.getElementById('signout').addEventListener('click', () => {
      S.token.clear();
      location.href = '../' + S.keep;
    });
    mineCard.hidden = false;
    list();
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    hide();
    if (!S.token.get()) return (location.href = loginHref());
    const monthly = form.elements.frequency.value === 'monthly';
    const amount = cents(form.elements.amount.value);
    if (Number.isNaN(amount)) return show('error', esc(T.notAnAmount));
    const body = { amount, public: form.elements.public.checked };
    if (body.public) body.name = form.elements.name.value;
    busy(document.getElementById('give'), async () => {
      const path = monthly ? '/monthly-donations' : '/donations';
      const done = await command(path, { body, auth: S.token.get() });
      if (!done) return;
      // The provider's page is opened by a reaction, after the command answered: read until it is there.
      const page = await payUrl(path + '/' + encodeURIComponent(done.result.id));
      if (page) location.href = page;
      else show('notice', esc(T.stillPending));
    });
  });

  async function payUrl(path) {
    const until = Date.now() + 15000;
    while (Date.now() < until) {
      const { status, data } = await S.call(path, { auth: S.token.get() });
      if (status === 200 && data && data.payUrl) return data.payUrl;
      await new Promise(r => setTimeout(r, 500));
    }
    return null;
  }

  async function list() {
    const { status, data } = await S.call('/monthly-donations/mine', { auth }).catch(() => ({ status: 0 }));
    if (status === 401) return (location.href = loginHref());
    if (status !== 200 || !Array.isArray(data)) {
      mine.innerHTML = `<p class="muted">${esc(T.network)}</p>`;
      return;
    }
    if (!data.length) {
      mine.innerHTML = `<p class="muted">${esc(T.labels.none)}</p>`;
      return;
    }
    mine.innerHTML = data.map(row).join('');
    mine.querySelectorAll('[data-stop]').forEach(button =>
      button.addEventListener('click', () => {
        if (!confirm(T.labels.stopConfirm)) return;
        hide();
        busy(button, async () => {
          const done = await command(`/monthly-donations/${encodeURIComponent(button.dataset.stop)}/stop`, {
            body: {},
            auth,
          });
          if (done) show('ok', esc(T.labels.stopped));
          await list();
        });
      }),
    );
    mine.querySelectorAll('form[data-change]').forEach(change =>
      change.addEventListener('submit', event => {
        event.preventDefault();
        hide();
        const amount = cents(change.elements.amount.value);
        if (Number.isNaN(amount)) return show('error', esc(T.notAnAmount));
        busy(change.querySelector('button'), async () => {
          const done = await command(`/monthly-donations/${encodeURIComponent(change.dataset.change)}/change-amount`, {
            body: { amount },
            auth,
          });
          if (done) show('ok', esc(T.labels.changed));
          await list();
        });
      }),
    );
  }

  function row(m) {
    const L = T.labels;
    const facts = [
      `${esc(L.status[m.status] || m.status)}`,
      esc(L.monthsPaid.replace('{n}', m.monthsPaid)),
      esc(L.since.replace('{date}', S.day(m.createdAt.slice(0, 10), T.locale))),
    ];
    if (m.endedAt) facts.push(esc(L.ended.replace('{date}', S.day(m.endedAt.slice(0, 10), T.locale))));
    if (m.public && m.name) facts.push(esc(L.publicAs.replace('{name}', m.name)));
    const ended = m.status === 'stopped' || m.status === 'lapsed' || m.status === 'abandoned';
    const actions = [];
    if (m.status === 'pending' && m.payUrl) {
      actions.push(`<a class="pill-btn primary" href="${esc(m.payUrl)}">${esc(L.payFirst)}</a>`);
    }
    if (!ended) actions.push(`<button class="pill-btn" type="button" data-stop="${esc(m.id)}">${esc(L.stop)}</button>`);
    const change =
      m.status === 'active'
        ? `<form class="inline" data-change="${esc(m.id)}">
            <div class="field"><label for="amount-${esc(m.id)}">${esc(L.newAmount)}</label>
              <input id="amount-${esc(m.id)}" name="amount" type="text" inputmode="decimal" required /></div>
            <button class="pill-btn" type="submit">${esc(L.change)}</button>
          </form>`
        : '';
    return `<article class="monthly" data-status="${esc(m.status)}">
        <h3>${esc(L.perMonth.replace('{amount}', money(m.amount)))}</h3>
        <p class="muted">${facts.join(' · ')}</p>
        ${actions.length ? `<div class="actions">${actions.join('')}</div>` : ''}
        ${change}
      </article>`;
  }
})();
