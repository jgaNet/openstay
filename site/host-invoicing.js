// A host's invoicing (ADR 149): the details their invoices are issued under (GET and PUT /hosts/me/invoicing-details), and the
// invoices and credit notes issued in their name (GET /hosts/me/invoices). An invoice a traveller asked for waits for the details,
// and is issued once they are given. The page decides nothing: every value and refusal is the API's, in the page's words.
(() => {
  const T = window.OPENSTAY_UI;
  const I = T.invoicing;
  const S = window.OpenStay;
  const box = document.getElementById('invoicing');
  const auth = S.token.get();
  if (!box || !S.api || !auth) return;
  const { show, hide, command, busy } = S.page({
    T,
    alertBox: document.getElementById('alert'),
    loginHref: '../login/',
  });
  const esc = S.esc;
  const money = (c, cur) => S.money(c, cur, T.locale);
  const day = iso => S.day(iso, T.locale);

  async function load() {
    const [details, issued] = await Promise.all([
      S.call('/hosts/me/invoicing-details', { auth }),
      S.call('/hosts/me/invoices', { auth }),
    ]);
    // Only a host has invoicing details: any other account is not shown the section.
    if (details.status !== 200 || !details.data) return;
    const d = details.data;
    const documents = issued.status === 200 && Array.isArray(issued.data) ? issued.data : [];
    const input = (name, value, label, extra = '') =>
      `<div class="field"><label for="invoicing-${name}">${label}</label><input id="invoicing-${name}" type="text" name="${name}" value="${esc(value || '')}" ${extra} /></div>`;
    box.innerHTML = `<h2>${I.title}</h2>
      <p class="muted">${I.intro}</p>
      ${d.declared ? '' : `<p class="alert notice">${I.none}</p>`}
      <form id="invoicing-form" class="invoice-form">
        ${input('name', d.name, I.name, 'required maxlength="120" autocomplete="organization"')}
        <div class="field"><label for="invoicing-address">${I.address}</label><textarea id="invoicing-address" name="address" required maxlength="400" rows="3" autocomplete="street-address">${esc(d.address || '')}</textarea></div>
        ${input('registrationNumber', d.registrationNumber, I.registration, 'maxlength="40"')}
        ${input('vatNumber', d.vatNumber, I.vatNumber, 'maxlength="40"')}
        ${input('vatMention', d.vatMention, I.vatMention, 'maxlength="200"')}
        <p class="muted small">${I.note}</p>
        <button class="pill-btn primary" type="submit">${I.save}</button>
      </form>
      <h3>${I.issued}</h3>
      ${
        documents.length
          ? `<ul class="issued-invoices">${documents
              .map(
                x =>
                  `<li><a href="../invoice/?booking=${encodeURIComponent(x.bookingId)}${S.keep ? '&' + S.keep.slice(1) : ''}"><span class="tabular">${esc(x.number)}</span></a> · ${x.kind === 'credit-note' ? I.creditNote : I.invoice} · ${esc(x.billedTo.name)} · <b class="tabular">${money(x.total, x.currency)}</b> · ${day(String(x.issuedAt).slice(0, 10))}</li>`,
              )
              .join('')}</ul>`
          : `<p class="muted">${I.noneIssued}</p>`
      }`;
    box.hidden = false;
    if (location.hash === '#invoicing') box.scrollIntoView();
    const form = document.getElementById('invoicing-form');
    form.addEventListener('submit', e => {
      e.preventDefault();
      busy(form.querySelector('button[type=submit]'), async () => {
        hide();
        const body = { name: form.name.value, address: form.address.value };
        for (const key of ['registrationNumber', 'vatNumber', 'vatMention']) {
          if (form[key].value.trim()) body[key] = form[key].value.trim();
        }
        const made = await command('/hosts/me/invoicing-details', { method: 'PUT', body, auth });
        if (!made) return;
        show('ok', I.saved);
        load();
      });
    });
  }
  load().catch(() => null);
})();
