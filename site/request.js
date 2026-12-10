// A booking request, for its host: the page a request's email links to (`request/#<booking id>`). It reads the booking
// (GET /bookings/{id}, which its host may read) and its listing (GET /listings/{id}), shows the stay, the price and when the
// request expires, and lets the host accept it (POST /bookings/{id}/accept) or decline it (POST /bookings/{id}/decline),
// signed in on OpenStay's own page. The page decides nothing: who may answer, and until when, is the API's to refuse.
(() => {
  const T = window.OPENSTAY_UI;
  const S = window.OpenStay;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  const money = (c, cur) => S.money(c, cur, T.locale);
  const day = iso => S.day(iso, T.locale);
  const when = iso => S.when(iso, T.locale);
  const box = document.getElementById('request');
  const id = decodeURIComponent(location.hash.replace(/^#/, ''));
  // Another request named in the address bar is another page.
  window.addEventListener('hashchange', () => location.reload());
  const here = () => location.pathname + location.search + location.hash;
  const toLogin = () =>
    (location.href = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here()));

  if (!S.api) return show('notice', T.prelaunch);
  if (!id) return show('error', T.noId);
  const auth = S.token.get();
  if (!auth) return void toLogin();
  document.getElementById('signout').addEventListener('click', () => {
    S.token.clear();
    location.href = '../' + S.keep;
  });
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  load();

  async function load() {
    box.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/bookings/' + encodeURIComponent(id), { auth });
    if (r.status === 401) return (S.token.clear(), toLogin());
    if (r.status === 403 || r.status === 404) return void (box.innerHTML = `<p class="alert error">${T.notYours}</p>`);
    if (r.status !== 200) return void (box.innerHTML = `<p class="alert error">${T.network}</p>`);
    const b = r.data;
    const me = await S.call('/accounts/me', { auth });
    const traveller = me.status === 200 && me.data.id === b.travellerId;
    const l = await S.call('/listings/' + encodeURIComponent(b.listingId), { auth });
    const listing = l.status === 200 ? l.data : null;
    const nights = Math.round((Date.parse(b.checkOut) - Date.parse(b.checkIn)) / 86400000);
    const guests = b.guests + (b.children || 0);
    box.innerHTML = `<p class="kicker">${T.kicker}</p>
      <h1>${listing ? esc(listing.title) : T.aListing}</h1>
      ${listing ? `<p class="muted">${esc(listing.city)} · <a href="../${traveller ? 'listing' : 'host'}/${S.keep}#${encodeURIComponent(b.listingId)}">${T.seeListing}</a></p>` : ''}
      <section class="auth-card">
        <dl class="approval-args">
          <dt>${T.dates}</dt><dd>${day(b.checkIn)} → ${day(b.checkOut)} · ${T.nights.replace('{n}', nights)}</dd>
          <dt>${T.guests}</dt><dd>${guests}</dd>
          <dt>${T.total}</dt><dd>${b.total === 0 ? T.freeStay : money(b.total, b.currency)}</dd>
        </dl>
      </section>
      ${b.introduction ? `<section class="auth-card"><h2>${T.introduction}</h2><p>${esc(b.introduction)}</p></section>` : ''}
      <div id="decision"></div>`;
    // The traveller who asked reads the request here too, and answers nothing: their booking is on their own page.
    if (traveller)
      document.getElementById('decision').innerHTML =
        `<p class="alert notice">${T.yourRequest} <a href="../bookings/${S.keep}#${encodeURIComponent(b.id)}">${T.seeBooking}</a></p>`;
    else decision(b);
  }

  // A request waiting for its host is answered here; any other state is told as it is.
  function decision(b) {
    const zone = document.getElementById('decision');
    if (b.status !== 'requested') {
      zone.innerHTML = `<p class="alert notice">${T.already[b.status] || T.already.other}</p>`;
      return;
    }
    zone.innerHTML = `<p class="muted">${T.expiresAt.replace('{when}', when(b.expiresAt))}</p>
      <div class="actions"><button class="pill-btn primary" type="button" id="accept">${T.accept}</button><button class="pill-btn" type="button" id="decline">${T.decline}</button></div>
      <p class="muted small">${T.acceptNote}</p>`;
    const answer = (path, confirmText, done) => e =>
      busy(e.currentTarget, async () => {
        hide();
        if (confirmText && !window.confirm(confirmText)) return;
        const made = await command('/bookings/' + encodeURIComponent(b.id) + path, { auth });
        if (!made) return;
        show('ok', done);
        load();
      });
    document.getElementById('accept').addEventListener('click', answer('/accept', null, T.accepted));
    document.getElementById('decline').addEventListener('click', answer('/decline', T.declineConfirm, T.declined));
  }
})();
