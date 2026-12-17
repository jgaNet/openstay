// My establishments, for an organisation that runs a hotel (ADR 109): the organisation and its trader information first
// (GET /organisations/mine, POST /organisations, GET and PUT /hosts/me/trader, with the consumer mediator of article 6.9 of the
// terms), then each establishment
// (GET /establishments/mine): opened, described, published; its room types, each priced once for all its units, given
// units in a batch or attached from a listing the organisation has, blocked a few units at a time, and read night by
// night. A unit is an ordinary listing: its own page sets what the type does not (a registration number, photos). The
// page decides nothing: every refusal is the API's rule, by its name, in the page's words.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const esc = S.esc;
  const money = (c, cur) => S.money(c, cur, T.locale);
  const cents = v => Math.round(Number(String(v).replace(',', '.')) * 100);
  const list = document.getElementById('list');
  const setup = document.getElementById('setup');
  const plural = (n, word) => `${n} ${n > 1 ? word : word.replace(/s$/, '')}`;
  let organisations = [];

  if (!S.api) return show('notice', T.prelaunch);
  const auth = S.token.get();
  if (!auth)
    return void (location.href =
      '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(location.pathname));
  document.querySelectorAll('a[data-keep]').forEach(a => a.setAttribute('href', a.getAttribute('href') + S.keep));
  const signedOut = () => (S.token.clear(), (location.href = '../login/' + S.keep));
  const form = (html, onSubmit, cls = '') => {
    const f = document.createElement('form');
    f.className = 'hotel-form ' + cls;
    f.noValidate = true;
    f.innerHTML = html;
    f.addEventListener('submit', e => {
      e.preventDefault();
      busy(f.querySelector('button[type=submit]'), async () => {
        hide();
        await onSubmit(f.elements, f);
      });
    });
    return f;
  };
  // A field with no type of its own is a text field, styled as one; its label names it (an id of its own on the page).
  let fields = 0;
  const field = (name, label, attrs = '') => {
    const id = `field-${name}-${++fields}`;
    return `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${name}" ${/\btype=/.test(attrs) ? '' : 'type="text" '}${attrs} /></div>`;
  };
  const area = (name, label, value = '') =>
    `<div class="field"><label>${label}</label><textarea name="${name}" rows="3">${esc(value)}</textarea></div>`;
  const today = new Date().toISOString().slice(0, 10);

  start();

  async function start() {
    await prerequisites();
    await load();
  }

  // ---- the organisation and its trader information: an establishment is an organisation's, a professional's ------
  async function prerequisites() {
    const [o, t] = await Promise.all([S.call('/organisations/mine', { auth }), S.call('/hosts/me/trader', { auth })]);
    if (o.status === 401) return signedOut();
    organisations = o.status === 200 && Array.isArray(o.data) ? o.data : [];
    const trader = t.status === 200 && t.data && t.data.legalName ? t.data : null;
    setup.innerHTML = `<h2>${T.setup.title}</h2>
      <ul class="trust-list">
        <li class="${organisations.length ? 'ok' : 'no'}">${organisations.length ? T.setup.organisations.replace('{names}', organisations.map(x => esc(x.name)).join(', ')) : T.setup.noOrganisation}</li>
        <li class="${trader ? 'ok' : 'no'}">${trader ? T.setup.trader.replace('{name}', esc(trader.legalName)).replace('{number}', esc(trader.registrationNumber)) : T.setup.noTrader}</li>
        ${trader ? `<li class="${trader.mediator ? 'ok' : 'no'}">${trader.mediator ? T.setup.mediator.replace('{name}', () => esc(trader.mediator.name)) : T.setup.noMediator}</li>` : ''}
      </ul>`;
    if (!organisations.length)
      setup.appendChild(
        form(
          `<div class="inline">${field('name', T.setup.organisationName, 'required maxlength="100"')}<button class="pill-btn" type="submit">${T.setup.createOrganisation}</button></div>`,
          async F => {
            const made = await command('/organisations', { body: { name: F.name.value.trim() }, auth });
            if (made) {
              show('ok', T.setup.organisationCreated);
              start();
            }
          },
        ),
      );
    // Declared or not, the host gives it here: again to change it, or to name the consumer mediator it adheres to
    // (terms, article 6.9), both of whose texts are left empty for none.
    const d = document.createElement('details');
    d.innerHTML = `<summary>${trader ? T.setup.updateTrader : T.setup.declareTrader}</summary>`;
    const value = text => `value="${esc(text || '')}"`;
    const mediator = (trader && trader.mediator) || null;
    d.appendChild(
      form(
        `${field('legalName', T.setup.legalName, `required ${value(trader && trader.legalName)}`)}${field('registrationNumber', T.setup.registrationNumber, `required ${value(trader && trader.registrationNumber)}`)}${field('address', T.setup.address, `required ${value(trader && trader.address)}`)}${field('mediatorName', T.setup.mediatorName, `maxlength="200" ${value(mediator && mediator.name)}`)}${field('mediatorWebsite', T.setup.mediatorWebsite, `type="url" placeholder="https://" maxlength="300" ${value(mediator && mediator.website)}`)}<p class="muted small">${T.setup.mediatorHint}</p><button class="pill-btn" type="submit">${T.setup.declare}</button>`,
        async F => {
          const mediatorName = F.mediatorName.value.trim();
          const mediatorWebsite = F.mediatorWebsite.value.trim();
          const made = await command('/hosts/me/trader', {
            method: 'PUT',
            body: {
              legalName: F.legalName.value.trim(),
              registrationNumber: F.registrationNumber.value.trim(),
              address: F.address.value.trim(),
              mediator: mediatorName || mediatorWebsite ? { name: mediatorName, website: mediatorWebsite } : null,
            },
            auth,
          });
          if (made) {
            show('ok', T.setup.traderDeclared);
            start();
          }
        },
        'trader-form',
      ),
    );
    setup.appendChild(d);
  }

  // ---- my establishments ----------------------------------------------------------------------------------------
  async function load() {
    list.innerHTML = `<p class="muted">${T.loading}</p>`;
    const r = await S.call('/establishments/mine', { auth });
    if (r.status === 401) return signedOut();
    if (r.status !== 200) return void (list.innerHTML = `<p class="alert error">${T.network}</p>`);
    list.innerHTML = '';
    if (organisations.length) list.appendChild(openForm());
    if (!r.data.length) list.insertAdjacentHTML('afterbegin', `<div class="empty"><p>${T.none}</p></div>`);
    for (const e of r.data) list.appendChild(establishmentCard(e));
  }

  // The countries a listing can be in, hence an establishment (its rooms are listings), named in the page's language.
  const COUNTRIES = ['AT', 'BE', 'CH', 'DE', 'ES', 'FR', 'GB', 'IE', 'IT', 'JP', 'LU', 'NL', 'PT', 'US'];
  function countries() {
    let name = c => c;
    try {
      const names = new Intl.DisplayNames([T.locale], { type: 'region' });
      name = c => names.of(c);
    } catch {
      /* an old browser: the codes */
    }
    return COUNTRIES.map(c => [c, name(c)])
      .sort((a, b) => a[1].localeCompare(b[1], T.locale))
      .map(([c, n]) => `<option value="${c}" ${c === 'FR' ? 'selected' : ''}>${esc(n)}</option>`)
      .join('');
  }
  function openForm() {
    const d = document.createElement('details');
    d.className = 'auth-card';
    d.innerHTML = `<summary><b>${T.open.title}</b></summary>`;
    d.appendChild(
      form(
        `<div class="field"><label>${T.open.organisation}</label><select name="organisationId">${organisations.map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select></div>
        ${field('name', T.open.name, 'required')}
        ${area('description', T.open.description)}
        ${field('address', T.open.address, 'required')}
        <div class="two">${field('city', T.open.city, 'required')}<div class="field"><label>${T.open.country}</label><select name="country">${countries()}</select></div></div>
        <div class="two">${field('currency', T.open.currency, 'maxlength="3" value="EUR"')}<div class="field"><label>${T.open.reception}</label><div class="inline"><input name="from" type="time" value="07:00" /><input name="to" type="time" value="23:00" /></div></div></div>
        <div class="field"><label>${T.open.language}</label><select name="language">${languages()}</select></div>
        <button class="pill-btn primary" type="submit">${T.open.submit}</button>`,
        async F => {
          const made = await command('/establishments', {
            body: {
              organisationId: F.organisationId.value,
              name: F.name.value.trim(),
              description: F.description.value.trim(),
              address: F.address.value.trim(),
              city: F.city.value.trim(),
              country: F.country.value.trim().toUpperCase(),
              currency: F.currency.value.trim().toUpperCase() || undefined,
              receptionHours: F.from.value && F.to.value ? { from: F.from.value, to: F.to.value } : null,
              language: F.language.value,
            },
            auth,
          });
          if (made) {
            show('ok', T.open.done);
            load();
          }
        },
      ),
    );
    return d;
  }

  const pill = s => `<span class="pill ${s}">${esc(T.status[s] || s)}</span>`;
  function establishmentCard(e) {
    const card = document.createElement('section');
    card.className = 'auth-card listing-card';
    card.id = 'e-' + e.id;
    const base = '/establishments/' + encodeURIComponent(e.id);
    card.innerHTML = `<div class="one-head"><div><h2>${esc(e.name)}</h2><p class="muted">${esc(e.address)} · ${esc(e.city)}, ${esc(e.country)}${e.receptionHours ? ' · ' + T.reception.replace('{from}', e.receptionHours.from).replace('{to}', e.receptionHours.to) : ''}</p></div><div>${pill(e.status)}</div></div>
      <div class="actions head-actions"></div>
      <div class="types"></div>`;
    const actions = card.querySelector('.head-actions');
    if (e.status !== 'published') {
      const b = document.createElement('button');
      b.className = 'pill-btn primary';
      b.type = 'button';
      b.textContent = T.publish;
      b.addEventListener('click', () =>
        busy(b, async () => {
          hide();
          const made = await command(base + '/publish', { body: undefined, auth });
          if (made) {
            show('ok', T.published);
            load();
          }
        }),
      );
      actions.appendChild(b);
    }
    // Where the hotel is: placed once, and every room of it is placed there.
    const placing = document.createElement('details');
    placing.innerHTML = `<summary>${T.place.title} <span class="muted small">${e.location ? T.place.placed : T.place.notPlaced}</span></summary><div class="picker"></div><div class="actions"><button class="pill-btn" type="button" disabled>${T.save}</button></div><p class="muted small">${T.place.note}</p>`;
    const placeSave = placing.querySelector('button');
    let point = null;
    placing.addEventListener('toggle', () => {
      if (!placing.open || placing.dataset.ready) return;
      placing.dataset.ready = '1';
      window.AkosteMap.picker(
        placing.querySelector('.picker'),
        { ...(e.location || {}), query: e.location ? '' : `${e.address}, ${e.city}` },
        p => {
          point = p;
          placeSave.disabled = false;
        },
      );
    });
    placeSave.addEventListener('click', () =>
      busy(placeSave, async () => {
        hide();
        if (!point) return;
        const made = await command(base + '/location', { method: 'PUT', body: point, auth });
        if (made) {
          show('ok', T.place.saved);
          load();
        }
      }),
    );
    actions.appendChild(placing);
    const describe = document.createElement('details');
    describe.innerHTML = `<summary>${T.describe}</summary>`;
    describe.appendChild(
      form(
        `${field('name', T.open.name, `required value="${esc(e.name)}"`)}${area('description', T.open.description, e.description)}${field('address', T.open.address, `required value="${esc(e.address)}"`)}<button class="pill-btn" type="submit">${T.save}</button>`,
        async F => {
          const body = {
            name: F.name.value.trim(),
            description: F.description.value.trim(),
            address: F.address.value.trim(),
          };
          if (e.receptionHours) body.receptionHours = e.receptionHours;
          const made = await command(base, { method: 'PUT', body, auth });
          if (made) {
            show('ok', T.saved);
            load();
          }
        },
      ),
    );
    actions.appendChild(describe);
    actions.appendChild(translations(e.language, e.translations || [], ['description'], base, T.translations.saved));
    actions.appendChild(channelManager(e));
    const types = card.querySelector('.types');
    types.innerHTML = `<h3>${T.types.title}</h3>${e.roomTypes.length ? '' : `<p class="muted small">${T.types.none}</p>`}`;
    for (const t of e.roomTypes) types.appendChild(typeCard(e, t));
    const add = document.createElement('details');
    add.innerHTML = `<summary><b>${T.types.add}</b></summary>`;
    add.appendChild(
      form(
        `${field('name', T.types.name, 'required')}${area('description', T.types.description)}<div class="two">${field('capacity', T.types.capacity, 'type="number" min="1" value="2" required')}${field('price', T.types.price.replace('{cur}', e.currency), 'type="number" min="0" step="0.01" required')}</div><div class="field"><label>${T.types.language}</label><select name="language">${languages()}</select><p class="muted small">${T.types.languageNote}</p></div><button class="pill-btn primary" type="submit">${T.types.addSubmit}</button>`,
        async F => {
          const made = await command(base + '/room-types', {
            body: {
              name: F.name.value.trim(),
              description: F.description.value.trim(),
              capacity: Number(F.capacity.value),
              nightlyPrice: cents(F.price.value),
              language: F.language.value,
            },
            auth,
          });
          if (made) {
            show('ok', T.types.added);
            load();
          }
        },
      ),
    );
    types.appendChild(add);
    return card;
  }

  // ---- the channel manager (the hotel-distribution storm, ADR 151): the establishment's connection to its property in the channel
  // manager (GET and POST /establishments/{id}/channel-connection), the mapping of its room types (PUT /channel-connections/{id}/mapping),
  // pause, resume and disconnect, and what was received and told (GET /channel-connections/{id}/activity). A connection is pending
  // until Channex sends the hotel code Akoste gave it (ADR 162): the code, read by the owner and the managers, is shown with what to do
  // with it, and an expired one is replaced by connecting again.
  function channelManager(e) {
    const C = T.channel;
    const box = document.createElement('details');
    const base = '/channel-connections/';
    const reasonOf = reason => (reason ? C.reasons[reason] || esc(reason) : '');
    const button = (label, cls, onClick) => {
      const b = document.createElement('button');
      b.className = 'pill-btn ' + cls;
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => busy(b, onClick));
      return b;
    };
    const render = async () => {
      const r = await S.call('/establishments/' + encodeURIComponent(e.id) + '/channel-connection', { auth });
      const connection = r.status === 200 ? r.data : null;
      const state = connection ? C[connection.status] || connection.status : C.none;
      box.innerHTML = `<summary>${C.title} <span class="muted small">· ${esc(state)}</span></summary><p class="muted small">${C.hint}</p>`;
      const pending = connection && connection.status === 'pending';
      if (!connection || connection.status === 'disconnected' || (pending && connection.hotelCodeExpired)) {
        if (pending) {
          const expired = document.createElement('p');
          expired.className = 'alert notice small';
          expired.textContent = C.codeExpired;
          box.appendChild(expired);
        }
        box.appendChild(
          form(
            `${field('propertyId', C.propertyId, `required value="${esc(connection ? connection.propertyId : '')}"`)}<button class="pill-btn primary" type="submit">${pending ? C.reconnect : C.connect}</button>`,
            async F => {
              const made = await command('/establishments/' + encodeURIComponent(e.id) + '/channel-connection', {
                body: { propertyId: F.propertyId.value.trim() },
                auth,
              });
              if (made) {
                show('ok', C.connectedDone);
                await render();
              }
            },
          ),
        );
        return;
      }
      const id = encodeURIComponent(connection.id);
      const head = document.createElement('p');
      head.className = 'muted small';
      head.textContent = C.property
        .replace('{id}', connection.propertyId)
        .replace('{when}', S.when(connection.connectedAt, T.locale));
      box.appendChild(head);

      // The hotel code: what to enter in Channex while pending, kept in sight once connected; never shown to a viewer (null).
      const code = document.createElement('div');
      if (connection.hotelCode === null) {
        code.innerHTML = `<p class="muted small">${esc(C.codeHidden)}</p>`;
      } else if (pending) {
        code.className = 'alert notice small';
        code.innerHTML = `<h4>${esc(C.codeTitle)}</h4><p><code>${esc(connection.hotelCode)}</code></p><p>${esc(
          C.codeSteps.replace('{when}', S.when(connection.hotelCodeExpiresAt, T.locale)),
        )}</p>`;
      } else {
        code.innerHTML = `<p class="muted small">${esc(C.codeKept.replace('{code}', connection.hotelCode))}</p>`;
      }
      box.appendChild(code);

      const mappingOf = typeId => connection.mappings.find(m => m.roomTypeId === typeId) || {};
      box.appendChild(
        form(
          `<h4>${C.mapping}</h4><p class="muted small">${C.mappingNote}</p>${e.roomTypes
            .map(
              (t, i) =>
                `<div class="two"><div class="field"><label>${esc(t.name)} · ${C.channelRoomType}</label><input type="text" name="room-${i}" aria-label="${esc(t.name)} · ${C.channelRoomType}" value="${esc(mappingOf(t.id).channelRoomTypeId || '')}" /></div><div class="field"><label>${C.channelRate}</label><input type="text" name="rate-${i}" aria-label="${esc(t.name)} · ${C.channelRate}" value="${esc(mappingOf(t.id).channelRateId || '')}" /></div></div>`,
            )
            .join('')}<button class="pill-btn" type="submit">${C.map}</button>`,
          async F => {
            const mappings = e.roomTypes
              .map((t, i) => ({
                roomTypeId: t.id,
                channelRoomTypeId: F['room-' + i].value.trim(),
                channelRateId: F['rate-' + i].value.trim(),
              }))
              .filter(m => m.channelRoomTypeId || m.channelRateId);
            const made = await command(base + id + '/mapping', { method: 'PUT', body: { mappings }, auth });
            if (made) {
              show('ok', C.mapped);
              await render();
            }
          },
        ),
      );

      const actions = document.createElement('div');
      actions.className = 'actions';
      const act = (path, done) => async () => {
        hide();
        const made = await command(base + id + path, { body: undefined, auth });
        if (made) {
          show('ok', done);
          await render();
        }
      };
      if (connection.status === 'connected') actions.appendChild(button(C.pause, '', act('/pause', C.paused2)));
      else if (connection.status === 'paused') actions.appendChild(button(C.resume, '', act('/resume', C.resumed)));
      const disconnect = act('/disconnect', C.disconnectedDone);
      actions.appendChild(
        button(C.disconnect, '', async () => (confirm(C.disconnectConfirm) ? disconnect() : undefined)),
      );
      box.appendChild(actions);

      const activity = await S.call(base + id + '/activity', { auth });
      const section = document.createElement('div');
      if (activity.status === 200) {
        const a = activity.data;
        const line = each =>
          `<li><span class="muted small">${esc(S.when(each.at, T.locale))}</span> · ${esc(C.kinds[each.kind] || each.kind)} · ${esc(
            C.subjects[each.subject] || each.subject,
          )}${each.nights ? ' · ' + C.nights.replace('{n}', each.nights) : ''}${
            each.bookingId ? ' · ' + C.booking.replace('{id}', esc(each.bookingId.slice(0, 8))) : ''
          }${each.reason ? ' · ' + reasonOf(each.reason) : ''}</li>`;
        section.innerHTML = `<h4>${C.activity}</h4>${
          a.notTold.length
            ? `<p class="alert notice small">${C.notTold} : ${a.notTold
                .map(
                  each =>
                    `${C.booking.replace('{id}', esc(each.bookingId.slice(0, 8)))} (${esc(C.subjects[each.subject] || each.subject)}, ${reasonOf(each.reason)})`,
                )
                .join(', ')}</p>`
            : ''
        }${a.entries.length ? `<ul class="small">${a.entries.slice(0, 30).map(line).join('')}</ul>` : `<p class="muted small">${C.noActivity}</p>`}`;
      }
      box.appendChild(section);
    };
    box.addEventListener('toggle', () => {
      if (!box.open || box.dataset.ready) return;
      box.dataset.ready = '1';
      render().catch(() => show('error', T.network));
    });
    box.innerHTML = `<summary>${C.title}</summary>`;
    return box;
  }

  // The languages a room type's text may be written in, each named in itself; the page's own language comes first, chosen.
  const LANGUAGES = [
    ['fr', 'Français'],
    ['en', 'English'],
    ['de', 'Deutsch'],
    ['es', 'Español'],
    ['it', 'Italiano'],
    ['pt', 'Português'],
    ['nl', 'Nederlands'],
  ];
  const languageName = tag => (LANGUAGES.find(([t]) => t === tag) || [tag, tag])[1];
  function languages(selected = (document.documentElement.lang || 'fr').slice(0, 2), except = null) {
    return LANGUAGES.filter(([tag]) => tag !== except)
      .map(([tag, name]) => `<option value="${tag}"${tag === selected ? ' selected' : ''}>${name}</option>`)
      .join('');
  }

  // The translations of a text (ADR 126): those it has, and a form that writes one, prefilled with the language's text when it has one.
  // `fields` names the texts translated (a type's name and description, an establishment's description alone).
  function translations(own, written, fields, path, savedMessage) {
    const d = document.createElement('details');
    const list = written.length
      ? T.translations.existing.replace('{list}', written.map(w => languageName(w.language)).join(', '))
      : T.translations.none;
    d.innerHTML = `<summary>${T.translations.title}</summary><p class="muted small">${T.translations.note}${' ' + esc(own ? T.translations.own.replace('{name}', languageName(own)) : T.translations.unknownOwn)} ${esc(list)}</p>`;
    const first = (LANGUAGES.find(([tag]) => tag !== own) || ['en'])[0];
    const textOf = tag => written.find(w => w.language === tag) || {};
    const html =
      `<div class="field"><label>${T.translations.language}</label><select name="language">${languages(first, own)}</select></div>` +
      (fields.includes('name') ? field('name', T.translations.name, 'required') : '') +
      area('description', T.translations.description) +
      `<button class="pill-btn" type="submit">${T.translations.submit}</button>`;
    const f = form(html, async F => {
      const body = { description: F.description.value.trim() };
      if (fields.includes('name')) body.name = F.name.value.trim();
      const made = await command(path + '/translations/' + encodeURIComponent(F.language.value), {
        method: 'PUT',
        body,
        auth,
      });
      if (made) {
        show('ok', savedMessage);
        load();
      }
    });
    // A form's own `name` is its attribute: its fields are read through its elements.
    const E = f.elements;
    const fill = () => {
      const text = textOf(E.language.value);
      if (fields.includes('name')) E.name.value = text.name || '';
      E.description.value = text.description || '';
    };
    E.language.addEventListener('change', fill);
    fill();
    d.appendChild(f);
    return d;
  }

  // ---- a room type: its price, its units, its blocks, its nights ------------------------------------------------
  function typeCard(e, t) {
    const box = document.createElement('article');
    box.className = 'room-type';
    const base = '/establishments/' + encodeURIComponent(e.id) + '/room-types/' + encodeURIComponent(t.id);
    box.innerHTML = `<div class="one-head"><div><h4>${esc(t.name)}</h4><p class="muted small">${plural(t.capacity, T.guests)} · ${money(t.nightlyPrice, t.currency)} ${T.perNight} · ${plural(t.units, T.units)}</p></div>
      ${e.status === 'published' ? `<a class="small" href="../room/${S.keep}#${encodeURIComponent(e.id)}/${encodeURIComponent(t.id)}">${T.seePage}</a>` : ''}</div>
      <div class="type-tools"></div>`;
    const tools = box.querySelector('.type-tools');
    const tool = (title, html, submit) => {
      const d = document.createElement('details');
      d.innerHTML = `<summary>${title}</summary>`;
      d.appendChild(form(html, submit));
      tools.appendChild(d);
      return d;
    };
    tools.appendChild(
      translations(t.language, t.translations || [], ['name', 'description'], base, T.translations.typeSaved),
    );
    tool(
      T.type.price,
      `<p class="muted small">${T.type.priceNote}</p><div class="inline">${field('price', T.types.price.replace('{cur}', t.currency), `type="number" min="0" step="0.01" value="${t.nightlyPrice / 100}" required`)}<button class="pill-btn" type="submit">${T.save}</button></div>`,
      async F => {
        const made = await command(base + '/price', {
          method: 'PUT',
          body: { nightlyPrice: cents(F.price.value) },
          auth,
        });
        if (made) {
          show('ok', T.type.priced);
          load();
        }
      },
    );
    tool(
      T.type.units,
      `<p class="muted small">${T.type.unitsNote}</p><div class="inline">${field('count', T.type.count, 'type="number" min="1" max="50" value="1" required')}<button class="pill-btn" type="submit">${T.type.addUnits}</button></div>`,
      async F => {
        const made = await command(base + '/units', { body: { count: Number(F.count.value) }, auth });
        if (made) {
          show('ok', T.type.unitsAdded.replace('{n}', made.result.unitIds.length));
          load();
        }
      },
    );
    tool(
      T.type.attach,
      `<p class="muted small">${T.type.attachNote}</p><div class="inline">${field('listingId', T.type.listingId, 'required')}<button class="pill-btn" type="submit">${T.type.attachSubmit}</button></div>`,
      async F => {
        const made = await command(base + '/units/attach', { body: { listingId: F.listingId.value.trim() }, auth });
        if (made) {
          show('ok', T.type.attached);
          load();
        }
      },
    );
    tool(
      T.type.block,
      `<p class="muted small">${T.type.blockNote}</p><div class="two">${field('from', T.type.from, `type="date" min="${today}" required`)}${field('to', T.type.to, `type="date" min="${today}" required`)}</div><div class="inline">${field('count', T.type.count, 'type="number" min="1" value="1" required')}<button class="pill-btn" type="submit">${T.type.blockSubmit}</button></div>`,
      async F => {
        const made = await command(base + '/block', {
          body: { count: Number(F.count.value), from: F.from.value, to: F.to.value },
          auth,
        });
        if (made) show('ok', T.type.blocked.replace('{n}', made.result.unitIds.length));
      },
    );
    const occ = tool(
      T.type.occupancy,
      `<div class="two">${field('from', T.type.from, `type="date" value="${today}" required`)}${field('to', T.type.to, `type="date" value="${new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10)}" required`)}</div><button class="pill-btn" type="submit">${T.type.read}</button><div class="occupancy"></div>`,
      async (F, f) => {
        const r = await S.call(`${base}/occupancy?from=${F.from.value}&to=${F.to.value}`, { auth });
        const out = f.querySelector('.occupancy');
        if (r.status !== 200)
          return void (out.innerHTML = `<p class="alert error">${esc((r.data && T.errors[r.data.error]) || T.network)}</p>`);
        out.innerHTML = `<table class="ledger-table tabular occupancy-table"><thead><tr><th>${T.type.night}</th><th>${T.type.free}</th><th>${T.type.booked}</th><th>${T.type.blockedW}</th></tr></thead><tbody>${r.data
          .map(
            n =>
              `<tr><td>${S.day(n.date, T.locale)}</td><td>${n.free} / ${n.units}</td><td>${n.booked}</td><td>${n.blocked}</td></tr>`,
          )
          .join('')}</tbody></table>`;
      },
    );
    occ.classList.add('occupancy-tool');
    // The units, each an ordinary listing: its page, and detached from the type to be searched on its own again.
    const units = document.createElement('details');
    units.innerHTML = `<summary>${T.type.unitList}</summary><div class="unit-list"><p class="muted small">${T.loading}</p></div>`;
    units.addEventListener('toggle', async () => {
      if (!units.open) return;
      const r = await S.call(base, { auth });
      const out = units.querySelector('.unit-list');
      if (r.status !== 200) return void (out.innerHTML = `<p class="alert error">${T.network}</p>`);
      if (!r.data.unitIds.length) return void (out.innerHTML = `<p class="muted small">${T.type.noUnits}</p>`);
      out.innerHTML = `<p class="muted small">${T.type.unitListNote}</p><ul class="unit-items">${r.data.unitIds
        .map(
          (u, i) =>
            `<li><a href="../listing/${S.keep}#${encodeURIComponent(u)}">${T.type.unitN.replace('{n}', i + 1)}</a> <code>${esc(u)}</code> <button type="button" class="linkbtn" data-detach="${esc(u)}">${T.type.detach}</button></li>`,
        )
        .join('')}</ul>`;
      out.querySelectorAll('[data-detach]').forEach(b =>
        b.addEventListener('click', () =>
          busy(b, async () => {
            hide();
            if (!confirm(T.type.detachConfirm)) return;
            const made = await command(base + '/units/' + encodeURIComponent(b.dataset.detach) + '/detach', {
              body: undefined,
              auth,
            });
            if (made) {
              show('ok', T.type.detached);
              load();
            }
          }),
        ),
      );
    });
    tools.appendChild(units);
    return box;
  }
})();
