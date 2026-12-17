// The traveller's passport (ADR 145): the card a host the traveller asked sees, built from GET /accounts/me/passport, beside what
// makes it — which elements a host sees (PUT …/visibility), the description (PUT /accounts/me/passport), the photo (PUT …/photo,
// the bytes; POST …/photo/remove), the stamps of the completed stays, and the travel preferences (PUT …/preferences), never shown.
// The page decides nothing: every value is the API's to refuse, and a refusal is shown in the page's words.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const esc = S.esc;
  const alertBox = document.getElementById('alert');
  const here = location.pathname;
  const loginHref = () => '../login/?next=' + encodeURIComponent(here) + S.keep.replace('?', '&');
  const { show, hide, command, busy } = S.page({
    T,
    alertBox,
    loginHref: '../login/',
    onSignedOut: () => (location.href = loginHref()),
  });
  const $ = id => document.getElementById(id);
  const ELEMENTS = ['photo', 'presentation', 'languages', 'city', 'since', 'stamps'];

  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  if (!S.api) {
    show('notice', T.prelaunch);
    document.querySelectorAll('button, input, select, textarea').forEach(each => (each.disabled = true));
    return;
  }
  const auth = S.token.get();
  if (!auth) return void (location.href = loginHref());

  // Opened with a traveller's id (passport/#<id>, from the bookings a host received), the page is that traveller's passport as
  // the host reads it (GET /accounts/:id/passport), and nothing else: the API refuses anyone the traveller did not ask.
  const traveller = decodeURIComponent(location.hash.slice(1));
  window.addEventListener('hashchange', () => location.reload());

  let passport = null;
  let photoUrl = null;
  let rating = null;

  // A month in full (« avril 2026 »), or short on a stamp (« avr. 2026 »), where room is scarce.
  const month = (ym, length = 'long') => {
    if (!ym) return '';
    const [y, m] = ym.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(T.locale, {
      month: length,
      year: 'numeric',
      timeZone: 'UTC',
    });
  };
  const country = code => {
    try {
      return code ? new Intl.DisplayNames([T.locale], { type: 'region' }).of(code) : '';
    } catch {
      return code || '';
    }
  };

  // A day on the welcome stamp, as a real stamp dates it (« 11 déc. 2026 »).
  const day = ymd => {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(T.locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  };

  // The stamps, inked by site/ink-stamp.js (ADR 146): each one's shape, ink and tilt come from its stay; the host's appreciation
  // on its band, the month in small where the shape has room. The welcome stamp (ADR 145), dated the day it was stamped, comes
  // last, as the oldest: every host sees it. Built as nodes, never as markup.
  function stampList(list, withCountry, welcome) {
    const ul = document.createElement('ul');
    ul.className = withCountry ? 'stamps' : 'stamps small';
    ul.setAttribute('aria-label', T.stampsTitle);
    const items = [...list, ...(welcome ? [{ welcome }] : [])];
    items.forEach((s, order) => {
      const inked = s.welcome
        ? AkosteInkStamp.welcomeStamp({
            key: passport.accountId,
            words: T.welcome,
            day: day(s.welcome.on),
            locale: T.locale,
          })
        : AkosteInkStamp.inkStamp({
            key: s.bookingId,
            city: s.city,
            country: withCountry ? country(s.country) : '',
            month: month(s.month, 'short'),
            appreciation: s.appreciation,
            words: (s.appreciation && T.appreciations[s.appreciation]) || null,
            locale: T.locale,
          });
      const li = document.createElement('li');
      li.className = `stamp ink-${inked.ink}`;
      li.dataset.shape = inked.kind;
      li.style.setProperty('--stamp-tilt', `${inked.tilt}deg`);
      li.style.setProperty('--stamp-order', order);
      li.append(inked.svg);
      ul.append(li);
    });
    return ul;
  }

  // The photo is never at a public address: the passport answers it inline (dataUrl); otherwise its bytes are read with the
  // bearer token and become an object URL.
  async function loadPhoto() {
    if (photoUrl && photoUrl.startsWith('blob:')) URL.revokeObjectURL(photoUrl);
    photoUrl = null;
    if (!passport.photo) return;
    if (passport.photo.dataUrl) return void (photoUrl = passport.photo.dataUrl);
    // A path of the API, never an address: the token goes to the API only.
    if (!/^\/(?!\/)/.test(String(passport.photo.url))) return;
    const response = await fetch(S.api + passport.photo.url, { headers: { authorization: 'Bearer ' + auth } });
    if (response.ok) photoUrl = URL.createObjectURL(await response.blob());
  }

  // The traveller's own photo, always shown to them beside its button, with whether hosts see it: the card above shows it only
  // when it is shown to hosts, as a host would see it.
  function ownPhoto() {
    const shownToHosts = passport.shown.includes('photo');
    $('photo-own').hidden = !photoUrl;
    if (photoUrl) $('photo-preview').src = photoUrl;
    $('photo-state').textContent = photoUrl ? (shownToHosts ? T.photoShownState : T.photoHiddenState) : '';
    $('photo-show').hidden = !photoUrl || shownToHosts;
  }

  async function loadRating() {
    const r = await S.call('/accounts/' + encodeURIComponent(passport.accountId) + '/guest-reviews', { auth });
    const list =
      r.status === 200 && Array.isArray(r.data) ? r.data.filter(each => typeof each.rating === 'number') : [];
    rating = list.length
      ? { average: list.reduce((n, each) => n + each.rating, 0) / list.length, count: list.length }
      : null;
  }

  // The card as a host sees it: the name and the visas always, each other element only when it is shown.
  function card() {
    const p = passport;
    // The traveller's own passport says what it shows; the one a host reads holds only what is shown, its name already made.
    const shown = new Set(
      p.shown || ['photo', 'presentation', 'languages', 'city', 'since', 'stamps'].filter(e => p[e] !== undefined),
    );
    const initial = [...(p.lastName || '')][0];
    const name =
      'name' in p
        ? p.name || T.noName
        : p.firstName
          ? p.firstName + (initial ? ' ' + initial.toUpperCase() + '.' : '')
          : T.noName;
    const letters = (
      'name' in p
        ? (p.name || '?')
            .split(' ')
            .map(w => w[0])
            .join('')
            .slice(0, 2)
        : (p.firstName || '?')[0] + (initial || '')
    ).toUpperCase();
    const face =
      shown.has('photo') && photoUrl
        ? `<img class="face" src="${photoUrl}" alt="${esc(T.photoAlt)}" />`
        : `<div class="face" aria-hidden="true">${esc(letters)}</div>`;
    const where = [
      shown.has('city') && p.city ? esc(p.city) : '',
      shown.has('since') && p.since ? esc(T.since.replace('{month}', month(p.since))) : '',
    ].filter(Boolean);
    const visa = (on, label) =>
      `<span class="visa${on ? '' : ' missing'}">${on ? '✓' : '·'} ${esc(label)}${on ? '' : ' — ' + esc(T.visaMissing)}</span>`;
    $('card-body').innerHTML = `
      ${face}
      <h2>${esc(name)}</h2>
      ${where.length ? `<p class="where">${where.join(' · ')}</p>` : ''}
      <div class="visas">${visa(p.visas.emailVerified, T.visaEmail)}${visa(p.visas.twoFactor, T.visaTwoFactor)}</div>
      ${shown.has('presentation') && p.presentation ? `<p class="bio">${esc(p.presentation)}</p>` : ''}
      ${shown.has('languages') && p.languages.length ? `<p class="speaks">${esc(T.speaks)} <strong>${esc(p.languages.join(', '))}</strong></p>` : ''}
      <p class="rating">${
        rating
          ? `★ <strong>${rating.average.toLocaleString(T.locale, { maximumFractionDigits: 1 })}</strong> · ${esc(T.reviews.replace('{count}', rating.count))}`
          : esc(T.noReviews)
      }</p>`;
    const stays = shown.has('stamps') ? p.stamps.slice(0, p.welcome ? 5 : 6) : [];
    if (stays.length || p.welcome) $('card-body').append(stampList(stays, false, p.welcome));
  }

  function toggles() {
    const shown = new Set(passport.shown);
    $('toggles').innerHTML =
      T.always
        .map(
          label => `<li class="always"><span>${esc(label)}</span><span class="tag">${esc(T.alwaysShown)}</span></li>`,
        )
        .join('') +
      ELEMENTS.map(
        id => `<li><span>${esc(T.elements[id][0])}<span class="hint">${esc(T.elements[id][1])}</span></span>
          <button type="button" class="switch" data-element="${id}" aria-pressed="${shown.has(id)}"
            aria-label="${esc(T.showToHost.replace('{element}', T.elements[id][0]))}"></button></li>`,
      ).join('');
  }

  function form() {
    const f = $('form-describe').elements;
    f.firstName.value = passport.firstName;
    f.lastName.value = passport.lastName;
    f.presentation.value = passport.presentation;
    f.languages.value = passport.languages.join(', ');
    f.city.value = passport.city;
    $('photo-remove').hidden = !passport.photo;
    const prefs = passport.preferences || { adults: 1, children: 0, pet: false, settings: [], currency: null };
    const g = $('form-preferences').elements;
    g.adults.value = prefs.adults;
    g.children.value = prefs.children;
    g.pet.checked = prefs.pet;
    g.currency.value = prefs.currency || '';
    document.querySelectorAll('#settings input').forEach(box => (box.checked = prefs.settings.includes(box.value)));
  }

  function carnet() {
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = T.noStamps;
    $('carnet').replaceChildren(
      ...(passport.stamps.length || passport.welcome ? [stampList(passport.stamps, true, passport.welcome)] : []),
      ...(passport.stamps.length ? [] : [note]),
    );
  }

  async function settings() {
    const r = await S.call('/listing-settings', { language: T.locale.slice(0, 2) });
    if (r.status !== 200 || !Array.isArray(r.data)) return;
    $('settings').innerHTML =
      `<legend>${esc(T.lookingFor)}</legend>` +
      r.data
        .flatMap(family => family.settings)
        .map(
          s =>
            `<label class="chip"><input type="checkbox" name="settings" value="${esc(s.name)}" />${esc(s.label)}</label>`,
        )
        .join('');
  }

  async function refresh() {
    const r = await S.call('/accounts/me/passport', { auth });
    if (r.status === 401) return void (S.token.clear(), (location.href = loginHref()));
    if (r.status !== 200) return void show('error', T.network);
    passport = r.data;
    await Promise.all([loadPhoto(), loadRating()]);
    card();
    ownPhoto();
    toggles();
    form();
    carnet();
  }

  $('toggles').addEventListener('click', e => {
    const button = e.target.closest('button.switch');
    if (!button) return;
    hide();
    const on = button.getAttribute('aria-pressed') !== 'true';
    busy(button, async () => {
      const done = await command('/accounts/me/passport/visibility', {
        method: 'PUT',
        body: { shown: { [button.dataset.element]: on } },
        auth,
      });
      if (done) await refresh();
      $('toggles').querySelector(`[data-element="${button.dataset.element}"]`)?.focus();
    });
  });

  // From the photo's own panel, the same choice as the switch « Photo »: show it to hosts.
  $('photo-show').addEventListener('click', e => {
    hide();
    busy(e.currentTarget, async () => {
      const done = await command('/accounts/me/passport/visibility', {
        method: 'PUT',
        body: { shown: { photo: true } },
        auth,
      });
      if (done) await refresh();
    });
  });

  $('form-describe').addEventListener('submit', e => {
    e.preventDefault();
    hide();
    const f = e.target.elements;
    busy($('describe-save'), async () => {
      const done = await command('/accounts/me/passport', {
        method: 'PUT',
        auth,
        body: {
          firstName: f.firstName.value,
          lastName: f.lastName.value,
          presentation: f.presentation.value,
          languages: f.languages.value
            .split(',')
            .map(each => each.trim())
            .filter(Boolean),
          city: f.city.value,
        },
      });
      if (done) {
        await refresh();
        show('ok', T.saved);
      }
    });
  });

  $('photo-file').addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    hide();
    busy($('photo-pick'), async () => {
      const done = await command('/accounts/me/passport/photo', { method: 'PUT', auth, raw: file });
      // The avatar of the bar is the passport's photo: the next page learns it again.
      try {
        localStorage.removeItem('akoste.nav');
      } catch {
        /* nothing kept */
      }
      e.target.value = '';
      if (done) {
        await refresh();
        show('ok', passport.shown.includes('photo') ? T.photoSaved : T.photoSavedHidden);
      }
    });
  });
  $('photo-pick').addEventListener('click', () => $('photo-file').click());
  $('photo-remove').addEventListener('click', e => {
    hide();
    busy(e.currentTarget, async () => {
      const done = await command('/accounts/me/passport/photo/remove', { auth });
      // The avatar of the bar is the passport's photo: the next page learns it again.
      try {
        localStorage.removeItem('akoste.nav');
      } catch {
        /* nothing kept */
      }
      if (done) {
        await refresh();
        show('ok', T.photoRemoved);
      }
    });
  });

  $('form-preferences').addEventListener('submit', e => {
    e.preventDefault();
    hide();
    const g = e.target.elements;
    busy($('preferences-save'), async () => {
      const done = await command('/accounts/me/passport/preferences', {
        method: 'PUT',
        auth,
        body: {
          adults: Number(g.adults.value),
          children: Number(g.children.value),
          pet: g.pet.checked,
          settings: [...document.querySelectorAll('#settings input:checked')].map(box => box.value),
          currency: g.currency.value || null,
        },
      });
      if (done) {
        await refresh();
        show('ok', T.saved);
      }
    });
  });

  async function readTraveller() {
    document.querySelector('main h1').textContent = T.travellerTitle;
    document.querySelector('main > .lede').textContent = T.travellerLede;
    document.querySelector('.passport-side').hidden = true;
    // The host reads the passport itself: the cover's line, which tells the traveller how hosts see theirs, is not theirs to read.
    document.querySelector('.pp-cover p').hidden = true;
    const r = await S.call('/accounts/' + encodeURIComponent(traveller) + '/passport', { auth });
    if (r.status === 401) return void (S.token.clear(), (location.href = loginHref()));
    if (r.status === 403) return void show('error', T.notShared);
    if (r.status === 404) return void show('error', T.travellerNotFound);
    if (r.status !== 200) return void show('error', T.network);
    passport = r.data;
    await Promise.all([loadPhoto(), loadRating()]);
    card();
  }

  (traveller ? readTraveller() : settings().then(refresh)).catch(() => show('error', T.network));
})();
