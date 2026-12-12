// The invoice of a stay (ADR 149): the host's invoice to the traveller and its credit notes (GET /bookings/{id}/invoice), each as a
// printed sheet the browser saves as a PDF. The page decides nothing: what it shows is what the API answers, in the page's words.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show } = S.page({ T: { ...T, errors: { unknown: '{name}' } }, alertBox, loginHref: '../login/' });
  const box = document.getElementById('documents');
  const money = (c, cur) => S.money(c, cur, T.locale);
  const day = iso => S.day(iso, T.locale);
  const esc = S.esc;
  const label = l => T.labels[l] || l;

  if (!S.api) {
    box.innerHTML = '';
    show('notice', T.prelaunch);
    return;
  }
  const auth = S.token.get();
  const bookingId = S.params.get('booking') || '';
  const up = document.documentElement.lang === 'en' ? '../../' : '../';
  if (!auth) {
    location.href = up + 'login/' + S.keep;
    return;
  }
  document.getElementById('signout')?.addEventListener('click', () => {
    S.token.clear();
    location.href = up + S.keep;
  });
  // The booking it is for, and the page in the other language, keep the booking.
  document.getElementById('back').href = `${up}bookings/${S.keep}#${encodeURIComponent(bookingId)}`;
  const other = document.querySelector('nav a[hreflang]');
  if (other) other.href = other.getAttribute('href') + location.search;
  document.getElementById('print').addEventListener('click', () => window.print());

  const party = (title, p, extra) => `<section class="party"><h3>${title}</h3>
    <p><b>${esc(p.name)}</b></p><p class="address">${esc(p.address)}</p>${extra}</section>`;

  function sheet(d) {
    const credit = d.kind === 'credit-note';
    // The credit note that cancels an invoice being corrected, rather than one for a refund.
    const cancels = credit && d.lines.length === 1 && d.lines[0].label === 'Cancellation';
    const s = d.seller;
    const sellerExtra =
      (s.registrationNumber ? `<p>${T.registration} ${esc(s.registrationNumber)}</p>` : '') +
      (s.vatNumber ? `<p>${T.vatNumber} ${esc(s.vatNumber)}</p>` : '');
    const billedExtra = d.billedTo.vatNumber ? `<p>${T.vatNumber} ${esc(d.billedTo.vatNumber)}</p>` : '';
    const stay = T.stay
      .replace('{from}', day(d.stay.checkIn))
      .replace('{to}', day(d.stay.checkOut))
      .replace('{guests}', d.stay.guests)
      .replace('{booking}', d.bookingId);
    const lines = d.lines
      .map(l => `<tr><td>${esc(label(l.label))}</td><td class="tabular">${money(l.amount, d.currency)}</td></tr>`)
      .join('');
    return `<article class="invoice-sheet" aria-label="${credit ? T.creditNote : T.invoice} ${esc(d.number)}">
      <header class="sheet-head">
        <h2>${credit ? T.creditNote : T.invoice} <span class="tabular">${T.number} ${esc(d.number)}</span></h2>
        <p>${T.date} : ${day(d.issuedAt.slice(0, 10))}</p>
      </header>
      <div class="parties">${party(T.seller, s, sellerExtra)}${party(T.billedTo, d.billedTo, billedExtra)}</div>
      <p class="stay">${esc(stay)}</p>
      ${credit && d.creditedNumber ? `<p>${esc((cancels ? T.cancels : T.credits).replace('{number}', d.creditedNumber))}</p>` : ''}
      ${d.replacesNumber ? `<p class="replaces">${esc(T.replaces.replace('{number}', d.replacesNumber))}</p>` : ''}
      ${d.replacedByNumber ? `<p class="replaced">${esc(T.replacedBy.replace('{number}', d.replacedByNumber))}</p>` : ''}
      <table class="invoice-lines">
        <thead><tr><th scope="col">${T.item}</th><th scope="col">${T.amount}</th></tr></thead>
        <tbody>${lines}</tbody>
        <tfoot><tr><th scope="row">${credit ? T.totalCredit : T.total}</th><td class="tabular">${money(d.total, d.currency)}</td></tr></tfoot>
      </table>
      <p class="mention">${esc(s.vatMention)}</p>
      <p class="muted small sheet-foot">${T.footer}</p>
    </article>`;
  }

  async function load() {
    const r = await S.call('/bookings/' + encodeURIComponent(bookingId) + '/invoice', { auth });
    if (r.status === 401) {
      S.token.clear();
      location.href = up + 'login/' + S.keep;
      return;
    }
    if (r.status !== 200 || !r.data) {
      box.innerHTML = '';
      show('error', T.notFound);
      return;
    }
    const inv = r.data;
    if (inv.status !== 'issued') {
      box.innerHTML = '';
      show('notice', T.awaiting);
      return;
    }
    const notes = (inv.creditNotes || []).filter(n => n.status === 'issued');
    // The invoice as it stands, its credit notes, then the invoices a correction replaced, which stay readable.
    box.innerHTML = [inv, ...notes, ...(inv.replaced || [])].map(sheet).join('');
    document.getElementById('print').hidden = false;
  }
  load().catch(() => {
    box.innerHTML = '';
    show('error', T.network);
  });
})();
