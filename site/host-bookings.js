// The bookings a host received, for every listing they have, on one page: the requests and confirmed bookings made on Akoste and
// the stays taken elsewhere (the outside-stays storm), each marked by `elsewhere`, whose stay shares a night with the range asked
// (GET /hosts/me/bookings?from=&to=), with the listings' titles (GET /listings/mine). A request waiting for its host links to the page
// where it is answered (request/#<id>). The page decides nothing: what is listed, and the refusal of a range, are the API's; the range
// first shown (this month and the next two) is a display default, not a decision.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  // A stay or a period in few words, as the locale writes a range: in figures in French (« 02/03/2027 – 05/03/2027 », ADR 185),
  // "2–5 Mar 2027" in English.
  const asDay = iso => new Date(iso + 'T00:00:00Z');
  const short = new Intl.DateTimeFormat(
    T.locale,
    T.locale.startsWith('fr')
      ? { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }
      : { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' },
  );
  const long = new Intl.DateTimeFormat(T.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const range = (format, from, to) =>
    typeof format.formatRange === 'function'
      ? format.formatRange(asDay(from), asDay(to))
      : `${format.format(asDay(from))} – ${format.format(asDay(to))}`;
  const money = (cents, currency) => S.money(cents, currency, T.locale);
  const body = document.getElementById('list-body');
  const form = document.getElementById('range');

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  const here = location.pathname + location.search + location.hash;
  const login = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here);
  if (!auth) return void (location.href = login);
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));

  // From the first of this month, a year ahead (the widest range the API reads, 365 nights): the stays under way and every
  // one to come, as the page first shows them.
  const iso = d => d.toISOString().slice(0, 10);
  const today = new Date();
  const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const last = new Date(first.getTime() + 365 * 24 * 60 * 60 * 1000);
  form.elements.from.value = S.params.get('from') || iso(first);
  form.elements.to.value = S.params.get('to') || iso(last);

  let titles = null;
  let entries = [];

  form.addEventListener('submit', e => {
    e.preventDefault();
    load().catch(() => show('error', T.network));
  });
  form.elements.origin.addEventListener('change', () => render());
  load().catch(() => show('error', T.network));

  async function listings() {
    if (titles) return titles;
    const r = await S.call('/listings/mine', { auth });
    titles = new Map(r.status === 200 && Array.isArray(r.data) ? r.data.map(l => [l.id, l.title]) : []);
    return titles;
  }

  async function load() {
    hide();
    body.innerHTML = `<p class="muted">${T.loading}</p>`;
    const from = form.elements.from.value;
    const to = form.elements.to.value;
    const r = await S.call('/hosts/me/bookings?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to), {
      auth,
    });
    if (r.status === 401) return (S.token.clear(), (location.href = login));
    if (r.status === 403)
      return void (body.innerHTML = `<div class="empty"><p>${T.notAHost}</p><a class="pill-btn primary" href="../signup/?role=host">${T.becomeHost}</a></div>`);
    if (r.status === 400) {
      body.innerHTML = '';
      return show('error', T.badRange);
    }
    if (r.status !== 200) return void (body.innerHTML = `<p class="alert error">${T.network}</p>`);
    await listings();
    entries = r.data;
    render();
  }

  const nightsOf = e =>
    typeof e.nights === 'number' ? e.nights : Math.round((new Date(e.checkOut) - new Date(e.checkIn)) / 86400000);
  const origin = e => (e.elsewhere ? (e.channel ? T.channels[e.channel] || esc(e.channel) : T.elsewhere) : T.akoste);
  // A stay booked here that costs something and is not paid yet (`paidAt` null) is booked, not confirmed: it is confirmed once
  // paid, by card or directly (ADR 165). A free stay is confirmed.
  const awaiting = e => !e.elsewhere && e.status === 'confirmed' && e.total > 0 && !e.paidAt;
  const status = e =>
    (e.elsewhere ? T.elsewhereStatus[e.status] : T.status[awaiting(e) ? 'awaitingPayment' : e.status]) || esc(e.status);
  const guest = e => {
    if (!e.elsewhere) {
      // A booking made on Akoste: its traveller's passport, as the host reads it.
      const guests = e.guests ? T.guests.replace('{n}', e.guests) : '';
      const passport = e.travellerId
        ? `<a href="../passport/${S.keep}#${encodeURIComponent(e.travellerId)}">${T.passport}</a>`
        : '';
      return [guests, passport].filter(Boolean).join(' · ');
    }
    const name = e.guestErased ? T.erased : e.guestName ? esc(e.guestName) : '';
    const guests = e.guests ? T.guests.replace('{n}', e.guests) : '';
    return [name, guests].filter(Boolean).join(' · ');
  };
  const amount = e => {
    if (e.elsewhere) return typeof e.amount === 'number' && e.currency ? money(e.amount, e.currency) : '—';
    return money(e.total, e.currency);
  };
  // The reader's own day, as an ISO date: a stay booked here is reviewed from its check-out day up to 14 days after it (the API
  // decides; the page only offers the link in that window).
  const localDay = offset => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const reviewable = e =>
    !e.elsewhere && e.status === 'confirmed' && e.checkOut <= localDay(0) && e.checkOut >= localDay(-14);
  const action = e => {
    if (!e.elsewhere && e.status === 'requested')
      return `<a class="pill-btn primary" href="../request/${S.keep}#${encodeURIComponent(e.id)}">${T.answer}</a>`;
    if (reviewable(e))
      return `<a class="pill-btn" href="../review/${S.keep}#${encodeURIComponent(e.id)}" data-review>${T.reviewGuest}</a>`;
    return '';
  };

  // The booking the address names, if any: the one a notice is about.
  const named = decodeURIComponent(location.hash.replace(/^#/, ''));

  function render() {
    const wanted = form.elements.origin.value;
    const shown = entries.filter(e => wanted === 'all' || (wanted === 'elsewhere') === Boolean(e.elsewhere));
    if (!shown.length) return void (body.innerHTML = `<div class="empty"><p>${T.none}</p></div>`);
    const here = shown.filter(e => !e.elsewhere).length;
    const away = shown.length - here;
    const nights = shown.reduce((sum, e) => sum + nightsOf(e), 0);
    const summary = T.summary.replace('{here}', here).replace('{away}', away).replace('{nights}', nights);
    const period = T.period.replace('{range}', esc(range(long, form.elements.from.value, form.elements.to.value)));
    body.innerHTML = `<p class="muted" id="summary"><strong id="period">${period}</strong><br />${summary}</p>
      <p class="origin-legend"><span><span class="origin-badge">${T.akoste}</span> ${T.legend.here}</span><span><span class="origin-badge away">${T.elsewhere}</span> ${T.legend.away}</span></p>
      <div class="table-scroll"><table class="ledger-table host-bookings">
        <caption class="sr-only">${T.caption}</caption>
        <thead><tr><th scope="col">${T.columns.dates}</th><th scope="col">${T.columns.listing}</th><th scope="col">${T.columns.origin}</th><th scope="col">${T.columns.guest}</th><th scope="col">${T.columns.status}</th><th scope="col">${T.columns.amount}</th><th scope="col"><span class="sr-only">${T.columns.action}</span></th></tr></thead>
        <tbody>${shown
          .map(
            e => `<tr data-id="${esc(e.id)}" class="${e.elsewhere ? 'elsewhere' : 'here'}${e.id === named ? ' named' : ''}"${e.id === named ? ' aria-current="true"' : ''}>
              <td data-label="${T.columns.dates}"><span class="stay-dates">${esc(range(short, e.checkIn, e.checkOut))}</span><br /><span class="muted small">${T.nights.replace('{n}', nightsOf(e))}</span></td>
              <td data-label="${T.columns.listing}"><a href="../listing/${S.keep}#${encodeURIComponent(e.listingId)}">${esc((titles && titles.get(e.listingId)) || T.aListing)}</a></td>
              <td class="origin"><span class="origin-badge${e.elsewhere ? ' away' : ''}">${origin(e)}</span></td>
              <td data-label="${T.columns.guest}">${guest(e)}</td>
              <td data-label="${T.columns.status}">${status(e)}</td>
              <td data-label="${T.columns.amount}">${amount(e)}</td>
              <td class="action">${action(e)}</td>
            </tr>`,
          )
          .join('')}</tbody>
      </table></div>`;
    // The booking a notice is about (`#<booking id>`, from an email, a push or the inbox): marked, and brought into view.
    const row = named && body.querySelector('tr.named');
    if (row) row.scrollIntoView({ block: 'center' });
  }
})();
