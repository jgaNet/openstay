// The administrators' page for the terms of use (request 98, terms article 4.2): the version in force and the next one announced
// (GET /terms), and a form that publishes a new version (POST /admin/terms) — its number, the date it takes effect, its text in
// Markdown, typed or loaded from a file, previewed as accounts will read it (terms-text.js). A version is never changed once
// published, and publishing tells every account: the page asks before it publishes, and says which passages of the text are still
// to fill in (in square brackets) before it does. The rules themselves (the notice of fifteen days, a version published twice) are
// the domain's: the page shows its refusals by name.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../../login/' });
  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
  const day = iso => new Date(iso).toLocaleDateString(T.locale, { dateStyle: 'long' });
  const DAY = 24 * 60 * 60 * 1000;

  const current = document.getElementById('current');
  const form = document.getElementById('form-publish');
  const version = document.getElementById('terms-version');
  const effective = document.getElementById('terms-effective');
  const hint = document.getElementById('effective-hint');
  const body = document.getElementById('terms-body');
  const file = document.getElementById('terms-file');
  const placeholders = document.getElementById('placeholders');
  const preview = document.getElementById('preview');
  const submit = document.getElementById('publish');

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  if (!auth) return void (location.href = '../../login/' + S.keep);

  /** The passages still to fill in: text in square brackets that is not a link's. */
  const blanks = text => [...new Set([...text.matchAll(/\[([^\]\n]{2,120})\](?!\()/g)].map(m => m[0]))];

  function render() {
    const text = body.value;
    preview.replaceChildren();
    if (text.trim()) window.renderTerms(preview, text, { prefix: 'preview-article', contents: T.contents });
    else preview.textContent = T.emptyPreview;
    const left = blanks(text);
    placeholders.hidden = !left.length;
    placeholders.textContent = left.length ? fill(T.placeholders, { list: left.join(', ') }) : '';
  }

  let inForce = null;
  async function load() {
    const r = await S.call('/terms');
    current.replaceChildren();
    const line = text => {
      const p = document.createElement('p');
      p.textContent = text;
      current.appendChild(p);
      return p;
    };
    if (r.status === 404) {
      inForce = null;
      line(T.none);
    } else if (r.status !== 200) {
      line(T.network).className = 'alert error';
      return;
    } else {
      inForce = r.data;
      line(fill(T.inForce, { version: inForce.version, date: day(inForce.effectiveAt || inForce.publishedAt) }));
      const next = inForce.upcoming;
      line(
        next
          ? fill(T.upcoming, { version: next.version, published: day(next.publishedAt), date: day(next.effectiveAt) })
          : T.noUpcoming,
      ).className = 'muted';
    }
    // The earliest date a later version may take effect, from this device's day; the server decides on its own clock.
    const earliest = new Date(Date.now() + 15 * DAY).toISOString().slice(0, 10);
    effective.min = inForce ? earliest : '';
    hint.textContent = inForce
      ? fill(T.hintNext, { date: day(earliest), date30: day(new Date(Date.now() + 30 * DAY).toISOString()) })
      : T.hintFirst;
  }

  file.addEventListener('change', async () => {
    const chosen = file.files && file.files[0];
    if (!chosen) return;
    body.value = await chosen.text();
    file.value = '';
    // A file named after its version (conditions-2026.1.fr.md) proposes that version.
    const named = /(\d{4}\.\d+)/.exec(chosen.name);
    if (named && !version.value.trim()) version.value = named[1];
    document.getElementById('preview-box').open = true;
    render();
  });
  body.addEventListener('input', render);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    hide();
    const v = version.value.trim();
    const text = body.value;
    if (blanks(text).length && !confirm(T.confirmPlaceholders)) return;
    if (!confirm(fill(T.confirm, { version: v }))) return;
    let made = null;
    await busy(submit, async () => {
      made = await command('/admin/terms', {
        body: { version: v, text, ...(effective.value ? { effectiveAt: effective.value } : {}) },
        auth,
      });
    });
    if (!made) return;
    show('ok', fill(T.published, { version: v }));
    form.reset();
    render();
    await load();
  });

  render();
  load();
})();
