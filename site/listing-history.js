// A listing's history (ADR 167): what happened at it, newest first, as the signed-in account reads it — its host side, one of its
// travellers, or an administrator (GET /listings/{id}/history, the id after the #). The entries are grouped by day, and can be
// narrowed to what they are about: the listing itself, its bookings, the reviews, the claims, the reports.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  const title = document.getElementById('history-title');
  const readAs = document.getElementById('read-as');
  const filters = document.getElementById('filters');
  const list = document.getElementById('history');

  if (!S.api) {
    show('notice', T.prelaunch);
    return;
  }
  const auth = S.token.get();
  if (!auth) {
    location.href = '../login/' + S.keep;
    return;
  }
  const listingId = decodeURIComponent(location.hash.slice(1));
  if (!listingId) {
    show('error', T.missing);
    return;
  }

  /** The words of a detail a label names: a mode, a visibility, an outcome, in the page's language when it has them. */
  const said = (group, value) => (T.values[group] && T.values[group][value]) || String(value);

  /** The sentence an entry reads as: the fact's label with its details filled in, or its public name for a fact the page does not know. */
  function label(entry) {
    const words = T.facts[entry.fact];
    if (!words) return entry.fact;
    const d = entry.details || {};
    const text = typeof words === 'string' ? words : d.free === false ? words.off : words.on;
    return text
      .replace('{mode}', said('mode', d.mode))
      .replace('{visibility}', said('visibility', d.visibility))
      .replace('{language}', String(d.language || '').toUpperCase())
      .replace('{currency}', String(d.currency || ''))
      .replace('{outcome}', said('outcome', d.outcome))
      .replace('{rating}', d.rating === undefined ? '' : String(d.rating).replace('.', T.decimal))
      .replace('{reason}', String(d.reason || ''))
      .replace('{wording}', String(d.wording || ''));
  }

  /** Who did it, as the reader may know it: a named person with their role, Akoste, or a role alone. */
  function author(by) {
    if (by.role === 'akoste') return T.byAkoste;
    const role = T.roles[by.role] || by.role;
    return by.name ? T.byNamed.replace('{name}', by.name).replace('{role}', role) : T.byRole.replace('{role}', role);
  }

  /** The stay a booking entry is about, by its dates. */
  function stay(entry) {
    const d = entry.details || {};
    if (entry.about !== 'booking' || !d.checkIn || !d.checkOut) return '';
    return T.stay
      .replace('{from}', S.day(String(d.checkIn), T.locale))
      .replace('{to}', S.day(String(d.checkOut), T.locale));
  }

  /** What the entry quotes: the reason or the note it was given with, when the reader may read it. */
  function quoted(entry) {
    const d = entry.details || {};
    const words = entry.fact === 'ListingReported' ? '' : d.reason || d.note;
    return words ? `<q class="history-quote">${esc(String(words))}</q>` : '';
  }

  function item(entry) {
    const time = entry.at
      ? `<time datetime="${esc(entry.at)}" title="${esc(S.when(entry.at, T.locale))}">${esc(
          new Date(entry.at).toLocaleTimeString(T.locale, { hour: '2-digit', minute: '2-digit' }),
        )}</time>`
      : '';
    const removed =
      entry.details && entry.details.removed === true ? ` <span class="pill">${esc(T.removed)}</span>` : '';
    return `<li class="history-item" data-about="${esc(entry.about)}" data-role="${esc(entry.by.role)}">
          <span class="history-mark" aria-hidden="true"></span>
          <div class="history-text">
            <p class="history-fact"><strong>${esc(label(entry))}</strong>${removed}</p>
            <p class="history-meta">${esc(T.about[entry.about] || entry.about)} · ${esc(author(entry.by))}${
              stay(entry) ? ` · ${esc(stay(entry))}` : ''
            }${time ? ' · ' + time : ''}</p>
            ${quoted(entry)}
          </div>
        </li>`;
  }

  /** The entries under the heading of their day, newest first, the undated ones last under their own heading. */
  function render(entries) {
    if (!entries.length) {
      list.innerHTML = `<p class="notice-empty">${esc(T.none)}</p>`;
      return;
    }
    const days = [];
    for (const entry of entries) {
      const key = entry.at ? entry.at.slice(0, 10) : '';
      const last = days[days.length - 1];
      if (last && last.key === key) last.entries.push(entry);
      else days.push({ key, entries: [entry] });
    }
    list.innerHTML = days
      .map(
        ({ key, entries: ofDay }) => `<section class="history-day">
        <h2>${esc(key ? S.day(key, T.locale) : T.undated)}</h2>
        <ol class="history-list">${ofDay.map(item).join('')}</ol>
      </section>`,
      )
      .join('');
  }

  function filtersOf(entries) {
    const present = ['listing', 'booking', 'review', 'claim', 'report'].filter(about =>
      entries.some(entry => entry.about === about),
    );
    if (present.length < 2) {
      filters.hidden = true;
      return;
    }
    filters.hidden = false;
    filters.innerHTML = ['all', ...present]
      .map(
        about =>
          `<button type="button" class="chip" data-about="${about}" aria-pressed="${about === 'all'}">${esc(
            T.filters[about],
          )}</button>`,
      )
      .join('');
    filters.addEventListener('click', event => {
      const button = event.target.closest('button[data-about]');
      if (!button) return;
      for (const each of filters.querySelectorAll('button')) each.setAttribute('aria-pressed', String(each === button));
      const about = button.dataset.about;
      render(about === 'all' ? entries : entries.filter(entry => entry.about === about));
    });
  }

  async function load() {
    list.innerHTML = S.waiting(esc(T.loading));
    const { status, data } = await S.call('/listings/' + encodeURIComponent(listingId) + '/history', { auth }).catch(
      () => ({ status: 0 }),
    );
    list.innerHTML = '';
    if (status === 401) {
      location.href = '../login/' + S.keep;
      return;
    }
    if (status === 404) return show('error', T.notFound);
    if (status === 403) return show('error', T.notYours);
    if (status !== 200 || !data) return show('error', T.network);

    title.textContent = data.title;
    document.title = `${data.title} — ${T.pageTitle}`;
    readAs.textContent = T.readAs[data.readAs] || '';
    readAs.hidden = !readAs.textContent;
    filtersOf(data.entries);
    render(data.entries);
  }

  window.addEventListener('hashchange', () => location.reload());
  load();
})();
