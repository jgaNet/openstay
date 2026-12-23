// A review of a stay that ended (`review/#<booking id>`), for whichever side of it reads the page. Its host reviews the guest
// (POST /bookings/{id}/guest-review): a rating, a comment and, if they give one, the one word the traveller's passport shows on
// the stay's stamp. Its traveller reviews the stay (POST /bookings/{id}/review): cleanliness, accuracy, communication and a
// comment. The page reads the booking (GET /bookings/{id}), who is reading it (GET /accounts/me), the reviews already written
// (GET /bookings/{id}/reviews) and the rules a comment is held to (GET /review-rules). It decides nothing: whether the stay took
// place, the window to review it, a rating's range, a comment's rules and the words a stamp may carry are the API's to refuse.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  const day = iso => S.day(iso, T.locale);
  const box = document.getElementById('review');
  const id = decodeURIComponent(location.hash.replace(/^#/, ''));
  window.addEventListener('hashchange', () => location.reload());
  const here = () => location.pathname + location.search + location.hash;
  const toLogin = () =>
    (location.href = '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(here()));

  if (!S.api) return show('notice', T.prelaunch);
  if (!id) return show('error', T.noId);
  const auth = S.token.get();
  if (!auth) return void toLogin();
  load().catch(() => show('error', T.network));

  // The five marks of a rating, as chips: the value is the API's to refuse if out of range.
  const stars = (name, label) =>
    `<fieldset class="setting-family"><legend>${label}</legend><div class="chips-pick">${[1, 2, 3, 4, 5]
      .map(
        n =>
          `<label class="chip-pick"><input type="radio" name="${name}" value="${n}" required /><span>${'★'.repeat(n)}</span></label>`,
      )
      .join('')}</div></fieldset>`;
  const shownStars = n =>
    `<span aria-label="${esc(T.outOf.replace('{n}', n))}">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;

  async function load() {
    box.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/bookings/' + encodeURIComponent(id), { auth });
    if (r.status === 401) return (S.token.clear(), toLogin());
    if (r.status === 403 || r.status === 404) return void (box.innerHTML = `<p class="alert error">${T.notYours}</p>`);
    if (r.status !== 200) return void (box.innerHTML = `<p class="alert error">${T.network}</p>`);
    const b = r.data;
    const [me, listing, written, rules] = await Promise.all([
      S.call('/accounts/me', { auth }),
      S.call('/listings/' + encodeURIComponent(b.listingId), { auth }),
      S.call('/bookings/' + encodeURIComponent(id) + '/reviews', { auth }),
      S.call('/review-rules'),
    ]);
    const traveller = me.status === 200 && me.data.id === b.travellerId;
    const title = listing.status === 200 ? esc(listing.data.title) : T.aListing;
    const reviews = written.status === 200 ? written.data : { traveller: null, host: null };
    const rule = rules.status === 200 ? rules.data : null;
    const mine = traveller ? reviews.traveller : reviews.host;
    box.innerHTML = `<p class="kicker">${traveller ? T.kickerStay : T.kickerGuest}</p>
      <h1>${title}</h1>
      <p class="muted">${day(b.checkIn)} → ${day(b.checkOut)}</p>
      <div id="review-body"></div>`;
    const body = document.getElementById('review-body');
    if (mine) return void (body.innerHTML = done(mine, traveller));
    body.innerHTML = traveller ? stayForm(rule) : guestForm(rule);
    const form = document.getElementById('review-form');
    form.addEventListener('submit', e => {
      e.preventDefault();
      hide();
      busy(form.querySelector('button[type=submit]'), async () => {
        const data = new FormData(form);
        const body = traveller
          ? {
              cleanliness: Number(data.get('cleanliness')),
              accuracy: Number(data.get('accuracy')),
              communication: Number(data.get('communication')),
              comment: String(data.get('comment') || ''),
            }
          : {
              rating: Number(data.get('rating')),
              comment: String(data.get('comment') || ''),
              appreciation: data.get('appreciation') ? String(data.get('appreciation')) : null,
            };
        const path = '/bookings/' + encodeURIComponent(id) + (traveller ? '/review' : '/guest-review');
        const outcome = await command(path, { body, auth });
        if (!outcome) return;
        show('success', T.sent);
        await load();
      });
    });
  }

  const commentField = rule => `<div class="field"><label for="review-comment">${T.comment}</label>
      <textarea id="review-comment" name="comment" rows="5" required></textarea>
      ${rule ? `<p class="hint">${esc(T.commentHint.replace('{min}', rule.minLength).replace('{max}', rule.maxLength))}</p>` : ''}</div>`;

  function guestForm(rule) {
    const words = Object.entries(T.appreciations);
    return `<form id="review-form" class="auth-card">
      ${stars('rating', T.rating)}
      ${commentField(rule)}
      <fieldset class="setting-family"><legend>${T.stampWord}</legend>
        <p class="hint">${T.stampHint}</p>
        <div class="chips-pick">
          <label class="chip-pick"><input type="radio" name="appreciation" value="" checked /><span>${T.noWord}</span></label>
          ${words.map(([value, label]) => `<label class="chip-pick"><input type="radio" name="appreciation" value="${esc(value)}" /><span>${esc(label)}</span></label>`).join('')}
        </div>
      </fieldset>
      <p class="hint">${T.once}</p>
      <button class="pill-btn primary" type="submit">${T.sendGuest}</button>
    </form>`;
  }

  function stayForm(rule) {
    return `<form id="review-form" class="auth-card">
      ${stars('cleanliness', T.cleanliness)}
      ${stars('accuracy', T.accuracy)}
      ${stars('communication', T.communication)}
      ${commentField(rule)}
      <p class="hint">${T.once}</p>
      <button class="pill-btn primary" type="submit">${T.sendStay}</button>
    </form>`;
  }

  function done(review, traveller) {
    const marks = traveller
      ? `<dl class="approval-args">
          <dt>${T.cleanliness}</dt><dd>${shownStars(review.cleanliness)}</dd>
          <dt>${T.accuracy}</dt><dd>${shownStars(review.accuracy)}</dd>
          <dt>${T.communication}</dt><dd>${shownStars(review.communication)}</dd>
        </dl>`
      : `<dl class="approval-args">
          <dt>${T.rating}</dt><dd>${shownStars(review.rating)}</dd>
          <dt>${T.stampWord}</dt><dd id="stamp-word">${review.appreciation ? esc(T.appreciations[review.appreciation] || review.appreciation) : T.noWord}</dd>
        </dl>`;
    return `<section class="auth-card" id="review-done">
      <h2>${T.yours}</h2>
      ${marks}
      <p>${esc(review.comment)}</p>
      <p class="muted small">${T.final}</p>
    </section>`;
  }
})();
