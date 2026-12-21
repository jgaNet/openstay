// My trips (ADR 179): the trips the account keeps with its group (GET /trips/mine), a new one (POST /trips), and one trip
// chosen by the hash (#<id>, GET /trips/{id}), day by day: its stages, with the booking each one has, and the places to visit,
// added, changed or removed by any member; the group, the invitation link to share and the member's own calendar link. The
// page decides nothing: every limit and refusal is the API's, shown in the page's words.
(() => {
  const T = window.AKOSTE_UI;
  const S = window.Akoste;
  const alertBox = document.getElementById('alert');
  const { show, hide, command, busy } = S.page({ T, alertBox, loginHref: '../login/' });
  const listView = document.getElementById('list');
  const listBody = document.getElementById('list-body');
  const oneView = document.getElementById('one');
  const oneBody = document.getElementById('one-body');
  const newTrip = document.getElementById('new-trip');
  const esc = S.esc;
  const day = iso => S.day(iso, T.locale);
  const short = iso =>
    new Date(iso + 'T00:00:00').toLocaleDateString(T.locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const plural = (n, [one, many]) => (n > 1 ? many : one).replace('{n}', n);
  const addDays = (iso, n) => {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const daysOf = (from, to) => {
    const days = [];
    for (let d = from; d <= to && days.length < 400; d = addDays(d, 1)) days.push(d);
    return days;
  };
  const link = url => (/^https?:\/\//i.test(url || '') ? url : null);
  const minutes = m =>
    m >= 60
      ? T.hours
          .replace('{h}', Math.floor(m / 60))
          .replace('{m}', m % 60 ? String(m % 60).padStart(2, '0') : '')
          .trim()
      : T.minutes.replace('{m}', m);

  if (!S.api) {
    show('notice', T.prelaunch);
    return;
  }
  const auth = S.token.get();
  if (!auth) {
    location.href =
      '../login/' + (S.keep ? S.keep + '&' : '?') + 'next=' + encodeURIComponent(location.pathname + location.hash);
    return;
  }

  let me = null;
  async function whoAmI() {
    if (me) return me;
    const { status, data } = await S.call('/accounts/me', { auth }).catch(() => ({ status: 0 }));
    if (status === 200 && data) me = data.id;
    return me;
  }

  // ---- The list ----------------------------------------------------------------------------------------------------

  async function list() {
    listView.hidden = false;
    oneView.hidden = true;
    document.title = T.titleList;
    listBody.innerHTML = `<p class="muted">${esc(T.loading)}</p>`;
    const { status, data } = await S.call('/trips/mine', { auth }).catch(() => ({ status: 0 }));
    if (status === 401) return void (location.href = '../login/' + S.keep);
    if (status !== 200 || !Array.isArray(data))
      return void (listBody.innerHTML = `<p class="alert error">${esc(T.network)}</p>`);
    listBody.innerHTML = data.length
      ? `<ul class="trip-list">${data
          .map(
            trip => `<li><a class="trip-card" href="#${esc(trip.id)}">
              <span class="trip-name">${esc(trip.name)}</span>
              <span class="muted">${esc(T.dates.replace('{from}', day(trip.from)).replace('{to}', day(trip.to)))}</span>
              <span class="trip-counts">${esc(
                [
                  plural(trip.stages, T.stagesCount),
                  plural(trip.visits, T.visitsCount),
                  plural(trip.members, T.membersCount),
                ].join(' · '),
              )}</span>
            </a></li>`,
          )
          .join('')}</ul>`
      : `<p class="muted">${esc(T.none)}</p>`;
  }

  newTrip.addEventListener('submit', e => {
    e.preventDefault();
    hide();
    const form = new FormData(newTrip);
    busy(newTrip.querySelector('button[type=submit]'), async () => {
      const outcome = await command('/trips', {
        body: {
          name: String(form.get('name') || ''),
          from: String(form.get('from') || ''),
          to: String(form.get('to') || ''),
        },
        auth,
      });
      if (!outcome) return;
      newTrip.reset();
      location.hash = outcome.result.id;
    });
  });

  // ---- One trip ----------------------------------------------------------------------------------------------------

  let trip = null;

  async function one(id) {
    listView.hidden = true;
    oneView.hidden = false;
    oneBody.innerHTML = `<p class="muted">${esc(T.loading)}</p>`;
    const [{ status, data }] = await Promise.all([
      S.call('/trips/' + encodeURIComponent(id), { auth }).catch(() => ({ status: 0 })),
      whoAmI(),
    ]);
    if (status === 401) return void (location.href = '../login/' + S.keep);
    if (status === 403 || status === 404)
      return void (oneBody.innerHTML = `<p class="alert error">${esc(status === 403 ? T.notMember : T.notFound)}</p>`);
    if (status !== 200 || !data) return void (oneBody.innerHTML = `<p class="alert error">${esc(T.network)}</p>`);
    trip = data;
    render();
  }

  const stageOn = d => trip.stages.filter(stage => stage.checkIn <= d && d < stage.checkOut);
  const arrivals = d => trip.stages.filter(stage => stage.checkIn === d);
  const departures = d => trip.stages.filter(stage => stage.checkOut === d);

  function bookingLine(stage) {
    const b = stage.booking;
    const away = stage.bookedElsewhere;
    if (away && (!b || b.cancelled)) {
      const more = [away.address, away.reference].filter(Boolean).join(' · ');
      return `<span class="pill ok" data-elsewhere>${esc(away.name ? T.bookedElsewhereAt.replace('{name}', away.name) : T.bookedElsewhere)}</span>${more ? ` <span class="muted">${esc(more)}</span>` : ''}`;
    }
    if (!b) return `<span class="muted">${esc(T.noBooking)}</span>`;
    if (b.cancelled) return `<span class="pill warn">${esc(T.bookingCancelled)}</span>`;
    return `<a href="../bookings/#${esc(b.id)}" data-nav-keep>${esc(T.booked.replace('{title}', b.listingTitle || T.aPlace))}</a>`;
  }

  // Each kind of visit its icon (the trips storm): the same as the assistant's view of the trip.
  const KIND_ICONS = {
    meal: 'M7 2v20M4 2v6a3 3 0 0 0 6 0V2M17 2c-2 2-3 5-3 8h3v12',
    walk: 'M4 16v-2.4C4 11.5 3 10.5 3 8c0-2.7 1.5-6 4.5-6C9.4 2 10 3.8 10 5.5c0 3.1-2 5.7-2 8.7V16a2 2 0 1 1-4 0ZM20 20v-2.4c0-2.1 1-3.1 1-5.6 0-2.7-1.5-6-4.5-6C14.6 6 14 7.8 14 9.5c0 3.1 2 5.7 2 8.7V20a2 2 0 1 0 4 0ZM16 17h4M4 13h4',
    culture: 'M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l8 5H4Z',
    nature: 'm8 3 4 8 5-5 5 15H2L8 3Z',
    activity:
      'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM13 5v2M13 17v2M13 11v2',
    shopping: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4ZM3 6h18M16 10a4 4 0 0 1-8 0',
    transport: 'M5 17h14v-5l-2-5H7l-2 5ZM5 12h14M7 17v2M17 17v2',
    other: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0ZM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  };
  const KINDS = Object.keys(KIND_ICONS);
  // A route on a map (the same address as a search's journey): from a place to another, or to a place from where the person is.
  const pointOf = place =>
    place && Number.isFinite(place.lat) && Number.isFinite(place.lng)
      ? `${place.lat},${place.lng}`
      : place && place.name;
  const directions = (from, to) =>
    `https://www.google.com/maps/dir/?api=1${from ? `&origin=${encodeURIComponent(from)}` : ''}&destination=${encodeURIComponent(to)}`;
  // A route through several places in turn: the first the origin, the last the destination, at most 9 in between.
  const through = places => {
    const stops = places.map(pointOf).filter(Boolean);
    if (!stops.length) return null;
    if (stops.length === 1) return directions(null, stops[0]);
    const [origin, ...rest] = stops;
    const destination = rest.pop();
    const between = rest.slice(0, 9);
    return (
      directions(origin, destination) + (between.length ? `&waypoints=${encodeURIComponent(between.join('|'))}` : '')
    );
  };
  /**
   * A day of the trip, as plan_trip answers it to the assistant's view (ADR 187): its route, from the stage it starts at (the one
   * left that day, else the one slept at) through its visits in the day's order (by their time, those with none after) to the
   * stage it ends at (the one slept at that night, else its last visit), and the points of its map whose coordinates are known.
   */
  const dayPlan = d => {
    const stops = trip.visits
      .filter(v => v.day === d && pointOf(v.place))
      .sort((a, b) => (a.time ? 0 : 1) - (b.time ? 0 : 1) || (a.time || '').localeCompare(b.time || ''));
    if (!stops.length) return { route: null, points: [] };
    const left = trip.stages.find(s => s.checkOut === d);
    const slept = trip.stages.find(s => s.checkIn <= d && d < s.checkOut);
    const start = left || slept;
    const route = through([start && start.place, ...stops.map(v => v.place), slept && slept.place].filter(Boolean));
    const located = place => place && Number.isFinite(place.lat) && Number.isFinite(place.lng);
    const ends = [start, slept].filter((s, i, all) => s && all.indexOf(s) === i);
    const points = [
      ...ends
        .filter(s => located(s.place))
        .map(s => ({ n: null, label: s.place.name, kind: 'stage', latitude: s.place.lat, longitude: s.place.lng })),
      ...stops.flatMap((v, i) =>
        located(v.place)
          ? [{ n: i + 1, label: v.title, kind: kindOf(v), latitude: v.place.lat, longitude: v.place.lng }]
          : [],
      ),
    ];
    return { route, points };
  };
  // A place's point, found by its name (OpenStreetMap's Nominatim, through map.js); null when the map is not there or finds none.
  const locate = name => (window.AkosteMap ? window.AkosteMap.locate(name) : Promise.resolve(null));
  const routeLink = (href, text, attrs = '') =>
    `<a class="link-btn trip-route" href="${esc(href)}" rel="noopener noreferrer" target="_blank"${attrs}>${esc(text)}</a>`;
  const RESERVATIONS = ['none', 'needed', 'booked'];
  const located = place => !!place && Number.isFinite(place.lat) && Number.isFinite(place.lng);
  const kindOf = visit => (KINDS.includes(visit.kind) ? visit.kind : 'other');

  // Whether a visit needs booking: still to book, with the button that says it is booked, or booked, with its reference.
  function reservationLine(visit) {
    if (visit.reservation === 'needed')
      return `<div class="trip-resa"><span class="pill warn" data-resa="needed">${esc(T.resaNeeded)}</span> <button type="button" class="link-btn" data-action="visit-booked" data-id="${esc(visit.id)}" aria-label="${esc(T.markBookedOf.replace('{title}', visit.title))}">${esc(T.markBooked)}</button></div>`;
    if (visit.reservation === 'booked')
      return `<div class="trip-resa"><span class="pill ok" data-resa="booked">${esc(T.resaBooked)}</span>${visit.reservationRef ? ` <span class="muted">${esc(visit.reservationRef)}</span>` : ''}</div>`;
    return '';
  }

  // A long text (a note, a summary) shows its first three lines, and a button that opens the rest and closes it again.
  const LONG = 140;
  function longText(tag, cls, text) {
    if (text.length <= LONG) return `<${tag}${cls ? ` class="${cls}"` : ''}>${esc(text)}</${tag}>`;
    return `<${tag} class="${cls ? cls + ' ' : ''}clamp">${esc(text)}</${tag}><button type="button" class="link-btn more" data-more aria-expanded="false">${esc(T.more)}</button>`;
  }
  document.addEventListener('click', e => {
    const button = e.target instanceof Element && e.target.closest('[data-more]');
    if (!button) return;
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.previousElementSibling.classList.toggle('clamp', !open);
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? T.less : T.more;
  });

  function visitItem(visit) {
    const url = link(visit.url);
    const kind = kindOf(visit);
    const when = [visit.time, visit.duration ? minutes(visit.duration) : null].filter(Boolean).join(' · ');
    return `<li class="trip-visit k-${kind}" data-visit="${esc(visit.id)}" data-kind="${kind}">
      <div class="trip-visit-main">
      <span class="trip-visit-kind" role="img" aria-label="${esc(T.kinds[kind])}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${KIND_ICONS[kind]}" /></svg></span>
      <div class="trip-visit-text">
        <strong>${esc(visit.title)}</strong>${when ? ` <span class="muted">${esc(when)}</span>` : ''}
        ${visit.place && visit.place.name ? `<div class="muted">${esc(visit.place.name)}</div>` : ''}
        ${visit.note ? longText('div', '', visit.note) : ''}
        ${reservationLine(visit)}
        ${url ? `<div><a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(T.openLink)}</a></div>` : ''}
        ${pointOf(visit.place) ? `<div>${routeLink(directions(null, pointOf(visit.place)), T.route, ` aria-label="${esc(T.routeTo.replace('{place}', visit.place.name))}"`)}</div>` : ''}
      </div>
      </div>
      <button type="button" class="link-btn" data-action="remove-visit" data-id="${esc(visit.id)}" aria-label="${esc(
        T.removeVisit.replace('{title}', visit.title),
      )}">${esc(T.remove)}</button>
    </li>`;
  }

  function render() {
    const owner = trip.ownerId === me;
    const days = daysOf(trip.from, trip.to);
    const invitation = new URL('join/#' + trip.invitation, location.href.split('#')[0]).href;
    document.title = T.titleOne.replace('{name}', trip.name);
    const program = days
      .map(d => {
        const staying = stageOn(d);
        const visits = trip.visits.filter(v => v.day === d).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
        const lines = [
          ...arrivals(d).map(
            s => `<li class="trip-move">${esc(T.arrive.replace('{place}', s.place.name))} · ${bookingLine(s)}</li>`,
          ),
          ...departures(d).map(
            s => `<li class="trip-move muted">${esc(T.leave.replace('{place}', s.place.name))}</li>`,
          ),
          ...(arrivals(d).length || departures(d).length
            ? []
            : staying.map(s => `<li class="trip-move muted">${esc(T.staying.replace('{place}', s.place.name))}</li>`)),
        ];
        const plan = dayPlan(d);
        return `<li class="trip-day" data-day="${d}">
          <h3>${esc(short(d))}</h3>
          ${plan.points.length ? `<div class="trip-day-map" data-day-map="${d}" role="img" aria-label="${esc(T.dayMap.replace('{places}', plan.points.map(p => (p.n ? `${p.n}. ${p.label}` : p.label)).join(', ')))}"></div>` : ''}
          ${plan.route ? `<p class="trip-day-route">${routeLink(plan.route, T.dayRoute, ' data-day-route')}</p>` : ''}
          ${lines.length ? `<ul class="trip-moves">${lines.join('')}</ul>` : ''}
          ${visits.length ? `<ul class="trip-visits">${visits.map(visitItem).join('')}</ul>` : ''}
        </li>`;
      })
      .join('');
    const options = days.map(d => `<option value="${d}">${esc(short(d))}</option>`).join('');
    const members = trip.members
      .map(
        m => `<li>
          <span>${esc(m.name || T.someone)}${m.owner ? ` <span class="pill">${esc(T.organiser)}</span>` : ''}${m.accountId === me ? ` <span class="muted">${esc(T.you)}</span>` : ''}</span>
          ${owner && !m.owner ? `<button type="button" class="link-btn" data-action="remove-member" data-id="${esc(m.accountId)}">${esc(T.removeMember)}</button>` : ''}
        </li>`,
      )
      .join('');
    const stages = trip.stages
      .map(
        (s, i) => `<li class="trip-stage" data-stage="${esc(s.id)}">
          <div><strong>${esc(s.place.name)}</strong>
          <div class="muted">${esc(T.dates.replace('{from}', day(s.checkIn)).replace('{to}', day(s.checkOut)))} · ${esc(plural(s.nights, T.nightsCount))}</div>
          <div>${bookingLine(s)}</div></div>
          <span class="trip-stage-actions">
            ${routeLink(
              directions(i > 0 ? pointOf(trip.stages[i - 1].place) : null, pointOf(s.place)),
              i > 0 ? T.routeFrom.replace('{place}', trip.stages[i - 1].place.name) : T.route,
            )}
            ${
              s.booking
                ? `<button type="button" class="link-btn" data-action="detach" data-id="${esc(s.id)}">${esc(T.detach)}</button>`
                : s.bookedElsewhere
                  ? `<button type="button" class="link-btn" data-action="not-elsewhere" data-id="${esc(s.id)}">${esc(T.notElsewhere)}</button>`
                  : `<a class="link-btn" href="../search/?city=${encodeURIComponent(s.place.name)}&checkIn=${s.checkIn}&checkOut=${s.checkOut}" data-nav-keep>${esc(T.findStay)}</a>`
            }
            ${PACKS.map(pack => {
              const waiting = waitingFor(s.id, pack).length;
              return located(s.place) || waiting
                ? `<button type="button" class="link-btn" data-action="deck" data-pack="${pack}" data-id="${esc(s.id)}">${esc(
                    T[pack === 'events' ? 'outingsAt' : 'sightsAt'].replace('{place}', s.place.name),
                  )}${waiting ? ` · ${esc(plural(waiting, T.waitingCount))}` : ''}</button>`
                : '';
            }).join('')}
            <button type="button" class="link-btn" data-action="remove-stage" data-id="${esc(s.id)}" aria-label="${esc(T.removeStage.replace('{place}', s.place.name))}">${esc(T.remove)}</button>
          </span>
          <div class="trip-deck" data-deck="${esc(s.id)}" hidden></div>
          ${
            s.booking && !s.booking.cancelled
              ? ''
              : `<details class="trip-elsewhere">
            <summary>${esc(s.bookedElsewhere ? T.elsewhereChange : T.elsewhereAsk)}</summary>
            <form class="trip-form" data-elsewhere-form="${esc(s.id)}">
              <p class="hint">${esc(T.elsewhereHint)}</p>
              <div class="field"><label for="away-name-${esc(s.id)}">${esc(T.elsewhereName)}</label><input type="text" id="away-name-${esc(s.id)}" name="name" maxlength="200" value="${esc(s.bookedElsewhere?.name || '')}" /></div>
              <div class="field"><label for="away-address-${esc(s.id)}">${esc(T.elsewhereAddress)}</label><input type="text" id="away-address-${esc(s.id)}" name="address" maxlength="200" value="${esc(s.bookedElsewhere?.address || '')}" /></div>
              <div class="field"><label for="away-reference-${esc(s.id)}">${esc(T.elsewhereReference)}</label><input type="text" id="away-reference-${esc(s.id)}" name="reference" maxlength="200" value="${esc(s.bookedElsewhere?.reference || '')}" /></div>
              <button type="submit" class="pill-btn">${esc(T.elsewhereSend)}</button>
            </form>
          </details>`
          }
        </li>`,
      )
      .join('');

    oneBody.innerHTML = `
      <h1>${esc(trip.name)}</h1>
      <p class="lede">${esc(T.dates.replace('{from}', day(trip.from)).replace('{to}', day(trip.to)))} · ${esc(plural(days.length, T.daysCount))}</p>

      <section class="trip-section" aria-labelledby="program-title">
        <h2 id="program-title">${esc(T.program)}</h2>
        <ol class="trip-days">${program}</ol>
      </section>

      <form class="auth-card trip-form" id="add-visit" aria-labelledby="add-visit-title">
        <h2 id="add-visit-title">${esc(T.addVisit)}</h2>
        <div class="field"><label for="visit-title">${esc(T.visitTitle)}</label><input type="text" id="visit-title" name="title" required maxlength="200" /></div>
        <div class="field"><label for="visit-kind">${esc(T.visitKind)}</label><select id="visit-kind" name="kind">${KINDS.map(
          kind => `<option value="${kind}"${kind === 'other' ? ' selected' : ''}>${esc(T.kinds[kind])}</option>`,
        ).join('')}</select></div>
        <div class="trip-row">
          <div class="field"><label for="visit-day">${esc(T.visitDay)}</label><select id="visit-day" name="day">${options}</select></div>
          <div class="field"><label for="visit-time">${esc(T.visitTime)}</label><input type="time" id="visit-time" name="time" /></div>
          <div class="field"><label for="visit-duration">${esc(T.visitDuration)}</label><input type="number" id="visit-duration" name="duration" min="1" max="1440" inputmode="numeric" /></div>
        </div>
        <div class="field"><label for="visit-place">${esc(T.visitPlace)}</label><input type="text" id="visit-place" name="place" maxlength="200" /></div>
        <div class="field"><label for="visit-note">${esc(T.visitNote)}</label><textarea id="visit-note" name="note" rows="2" maxlength="2000"></textarea></div>
        <div class="field"><label for="visit-url">${esc(T.visitUrl)}</label><input type="url" id="visit-url" name="url" placeholder="https://" /></div>
        <div class="trip-row">
          <div class="field"><label for="visit-reservation">${esc(T.visitReservation)}</label><select id="visit-reservation" name="reservation">${RESERVATIONS.map(
            each =>
              `<option value="${each}"${each === 'none' ? ' selected' : ''}>${esc(T.reservations[each])}</option>`,
          ).join('')}</select></div>
          <div class="field"><label for="visit-reservation-ref">${esc(T.visitReservationRef)}</label><input type="text" id="visit-reservation-ref" name="reservationRef" maxlength="120" /></div>
        </div>
        <button type="submit" class="pill-btn primary">${esc(T.addVisitSend)}</button>
      </form>

      <section class="trip-section" aria-labelledby="stages-title">
        <h2 id="stages-title">${esc(T.stages)}</h2>
        ${
          // The whole trip, stage after stage (ADR 191): one route through them all, in order.
          trip.stages.length > 1 && through(trip.stages.map(stage => stage.place))
            ? `<p class="trip-journey">${routeLink(
                through(trip.stages.map(stage => stage.place)),
                T.journeyRoute.replace('{n}', trip.stages.length),
                ' data-journey-route',
              )}</p>`
            : ''
        }
        ${stages ? `<ul class="trip-stages">${stages}</ul>` : `<p class="muted">${esc(T.noStages)}</p>`}
        <form class="trip-form trip-add-stage" id="add-stage" aria-label="${esc(T.addStage)}">
          <div class="field"><label for="stage-place">${esc(T.stagePlace)}</label><input type="text" id="stage-place" name="place" required maxlength="200" /></div>
          <div class="trip-row">
            <div class="field"><label for="stage-in">${esc(T.stageIn)}</label><input type="date" id="stage-in" name="checkIn" required min="${trip.from}" max="${trip.to}" value="${trip.from}" /></div>
            <div class="field"><label for="stage-out">${esc(T.stageOut)}</label><input type="date" id="stage-out" name="checkOut" required min="${trip.from}" max="${trip.to}" value="${trip.to}" /></div>
          </div>
          <button type="submit" class="pill-btn">${esc(T.addStage)}</button>
        </form>
      </section>

      <section class="trip-section" aria-labelledby="group-title">
        <h2 id="group-title">${esc(T.group)}</h2>
        <ul class="trip-members">${members}</ul>
        <div class="field">
          <label for="invitation">${esc(T.invitation)}</label>
          <div class="trip-copy"><input type="text" id="invitation" readonly value="${esc(invitation)}" /><button type="button" class="pill-btn" data-action="copy" data-target="invitation">${esc(T.copy)}</button></div>
          <span class="hint">${esc(T.invitationHint)}</span>
        </div>
        ${owner ? `<button type="button" class="link-btn" data-action="renew-invitation">${esc(T.renewInvitation)}</button>` : ''}
      </section>

      <section class="trip-section" aria-labelledby="calendar-title">
        <h2 id="calendar-title">${esc(T.calendar)}</h2>
        <p class="muted">${esc(T.calendarHint)}</p>
        <div id="calendar-link"><button type="button" class="pill-btn" data-action="calendar">${esc(T.showCalendar)}</button></div>
      </section>

      <p class="trip-end">${
        owner
          ? `<button type="button" class="pill-btn danger" data-action="delete">${esc(T.deleteTrip)}</button>`
          : `<button type="button" class="pill-btn" data-action="leave">${esc(T.leaveTrip)}</button>`
      }</p>`;

    // Each day's map, once its box is on the page.
    if (window.AkosteMap)
      for (const box of oneBody.querySelectorAll('[data-day-map]'))
        window.AkosteMap.itinerary(box, dayPlan(box.dataset.dayMap).points);

    const visitForm = document.getElementById('add-visit');
    visitForm.addEventListener('submit', e => {
      e.preventDefault();
      hide();
      const f = new FormData(visitForm);
      const text = name => String(f.get(name) || '').trim() || null;
      const duration = text('duration');
      const place = text('place');
      const visit = {
        title: String(f.get('title') || ''),
        kind: String(f.get('kind') || 'other'),
        day: String(f.get('day') || ''),
        time: text('time'),
        duration: duration === null ? null : Number(duration),
        place: place ? { name: place, lat: null, lng: null } : null,
        note: text('note'),
        url: text('url'),
        reservation: String(f.get('reservation') || 'none'),
        reservationRef: text('reservationRef'),
      };
      busy(visitForm.querySelector('button[type=submit]'), async () => {
        // The place's point, found by its name, for its route and the day's map: the visit is added without it when none is found.
        const at = place ? await locate(place) : null;
        if (at) visit.place = { name: place, lat: at.latitude, lng: at.longitude };
        if (await command(`/trips/${encodeURIComponent(trip.id)}/visits`, { body: { visits: [visit] }, auth }))
          await one(trip.id).then(() => show('ok', esc(T.visitAdded)));
      });
    });
    const stageForm = document.getElementById('add-stage');
    stageForm.addEventListener('submit', e => {
      e.preventDefault();
      hide();
      const f = new FormData(stageForm);
      const body = {
        place: { name: String(f.get('place') || ''), lat: null, lng: null },
        checkIn: String(f.get('checkIn') || ''),
        checkOut: String(f.get('checkOut') || ''),
      };
      busy(stageForm.querySelector('button[type=submit]'), async () => {
        const at = await locate(body.place.name);
        if (at) body.place = { name: body.place.name, lat: at.latitude, lng: at.longitude };
        if (await command(`/trips/${encodeURIComponent(trip.id)}/stages`, { body, auth }))
          await one(trip.id).then(() => show('ok', esc(T.stageAdded)));
      });
    });
  }

  // ---- What to do around a stage, one card at a time (ADR 189) -----------------------------------------------------------
  // Two packs per stage. The outings: the visits proposed to the group with a day, then the events DATAtourisme knows around the
  // stage's place on its days (GET /trips/{id}/stages/{stageId}/events). The places to visit: the visits proposed with no day, then
  // the sights and tables around it (GET …/sights), each on a day of the stay it is open, the first free one chosen. A card kept
  // (swiped right, the → key or the button) becomes a visit: a visit proposed is kept (POST /trips/{id}/suggestions/{sid}/keep),
  // anything else is added (POST /trips/{id}/visits). Passed (left), a visit proposed is passed for the whole group (…/pass); any
  // other card is only skipped, and asked again when the pack is opened again.
  const PACKS = ['events', 'sights'];
  const waitingFor = (stageId, pack) =>
    ((trip && trip.suggestions) || []).filter(
      s => s.stageId === stageId && (pack === 'events' ? s.day !== null : s.day === null),
    );
  let deck = null;

  // A visit proposed, as a card: who proposed it and why, and a day to choose when it has none.
  function proposalCard(suggestion, stage) {
    const member = trip.members.find(m => m.accountId === suggestion.suggestedBy);
    const days = suggestion.day ? [] : daysOf(stage.checkIn, stage.checkOut);
    const planned = new Set(trip.visits.map(v => v.day));
    return {
      id: suggestion.id,
      suggestion,
      title: suggestion.title,
      kind: suggestion.kind,
      day: suggestion.day || days.find(d => !planned.has(d)) || stage.checkIn,
      days: days.map(d => ({ day: d, opens: null, closes: null })),
      time: suggestion.time,
      place: suggestion.place,
      summary: suggestion.note,
      reason: suggestion.reason,
      proposedBy: suggestion.assistant
        ? T.suggestedByAssistant.replace('{name}', suggestion.assistant)
        : T.suggestedByMember.replace('{name}', (member && member.name) || T.someone),
      url: suggestion.url,
      distanceKm: null,
    };
  }

  async function openDeck(stageId, pack) {
    const stage = trip.stages.find(s => s.id === stageId);
    const box = oneBody.querySelector(`[data-deck="${CSS.escape(stageId)}"]`);
    if (!stage || !box) return;
    if (deck) closeDeck(deck.box !== box);
    box.hidden = false;
    box.innerHTML = `<p class="muted">${esc(pack === 'events' ? T.deckLoading : T.sightsLoading)}</p>`;
    const proposals = waitingFor(stageId, pack).map(s => proposalCard(s, stage));
    const lang = T.locale.startsWith('fr') ? 'fr' : 'en';
    const { status, data } = located(stage.place)
      ? await S.call(
          `/trips/${encodeURIComponent(trip.id)}/stages/${encodeURIComponent(stageId)}/${pack}?lang=${lang}`,
          { auth },
        ).catch(() => ({ status: 0 }))
      : { status: 400, data: { error: 'StageNotLocated' } };
    if (status === 401) return void (location.href = '../login/' + S.keep);
    const failure =
      status === 200 && data
        ? null
        : (data && data.error && (T.eventErrors[data.error] || T.errors[data.error])) || T.network;
    if (failure && !proposals.length) {
      box.innerHTML = `<p class="alert error">${esc(failure)}</p>`;
      return;
    }
    const found = failure
      ? []
      : pack === 'events'
        ? data.events
        : data.sights.map(sight => ({ ...sight, days: sight.openDays }));
    deck = {
      box,
      stage,
      pack,
      cards: [...proposals, ...found],
      at: 0,
      kept: 0,
      source: failure ? null : data.source,
      failure,
    };
    renderDeck();
  }

  function closeDeck(reload) {
    if (!deck) return;
    const { box, kept, passed } = deck;
    deck = null;
    box.hidden = true;
    box.innerHTML = '';
    // What was kept goes to the plan; a visit proposed and passed leaves the trip: the page is read again for both.
    if (reload && (kept || passed)) one(trip.id).then(() => kept && show('ok', esc(plural(kept, T.keptCount))));
  }

  const hoursOf = d => (d && d.opens ? `${d.opens}${d.closes ? `–${d.closes}` : ''}` : '');

  const icon = path => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" /></svg>`;
  const PIN_ICON = 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0ZM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z';

  // A card: the picture (or the kind's colours) with the title on it, then the day to choose, why, and who says so.
  function deckCard(card) {
    const kind = KINDS.includes(card.kind) ? card.kind : 'activity';
    const image = link(card.imageUrl);
    const url = link(card.url);
    const credit = card.imageCredit && link(card.imageCredit.page) ? card.imageCredit : null;
    let when = '';
    if (card.days && card.days.length) {
      const date = iso => new Date(iso + 'T00:00:00');
      when = `<fieldset class="deck-days"><legend>${esc(T.deckDay)}</legend><div class="deck-chips">${card.days
        .map(d => {
          const hours = hoursOf(d);
          return `<label title="${esc(short(d.day))}"><input type="radio" name="deck-day" value="${esc(d.day)}"${
            d.day === card.day ? ' checked' : ''
          } aria-label="${esc(short(d.day))}${hours ? `, ${esc(hours)}` : ''}" /><small>${esc(
            date(d.day).toLocaleDateString(T.locale, { weekday: 'short' }),
          )}</small><strong>${esc(date(d.day).toLocaleDateString(T.locale, { day: 'numeric', month: 'short' }))}</strong>${
            hours ? `<small>${esc(hours)}</small>` : ''
          }</label>`;
        })
        .join('')}</div></fieldset>`;
    } else if (card.firstDay) {
      const hours = [card.time, card.endTime].filter(Boolean).join(' – ');
      const dates =
        card.firstDay === card.lastDay
          ? short(card.firstDay)
          : T.dates.replace('{from}', day(card.firstDay)).replace('{to}', day(card.lastDay));
      when = `<p class="deck-card-when">${esc(dates)}${hours ? ` · ${esc(hours)}` : ''}</p>`;
    } else if (card.day)
      when = `<p class="deck-card-when">${esc(short(card.day))}${card.time ? ` · ${esc(card.time)}` : ''}</p>`;
    const away =
      card.distanceKm === null || card.distanceKm === undefined
        ? ''
        : T.away.replace('{km}', String(card.distanceKm).replace('.', T.locale.startsWith('fr') ? ',' : '.'));
    const foot = [
      card.publisher ? `<span>${esc(T.by.replace('{name}', card.publisher))}</span>` : '',
      credit
        ? `<a href="${esc(link(credit.page))}" rel="noopener noreferrer" target="_blank">${esc(
            T.photo.replace(
              '{credit}',
              [credit.author, credit.licence].filter(Boolean).join(', ') || 'Wikimedia Commons',
            ),
          )}</a>`
        : '',
    ].join('');
    return `<article class="deck-card k-${kind}${card.suggestion ? ' deck-card-proposed' : ''}" data-card="${esc(card.id)}" aria-labelledby="deck-card-title">
      <div class="deck-hero">
        ${
          image
            ? `<img class="deck-card-image" src="${esc(image)}" alt="" loading="lazy" referrerpolicy="no-referrer" draggable="false" />`
            : `<div class="deck-card-image deck-card-blank" aria-hidden="true">${icon(KIND_ICONS[kind])}</div>`
        }
        <div class="deck-shade" aria-hidden="true"></div>
        <div class="deck-top">
          <span class="deck-chip deck-chip-kind">${icon(KIND_ICONS[kind])}${esc(T.kinds[kind])}</span>
          ${away ? `<span class="deck-chip">${icon(PIN_ICON)}${esc(away)}</span>` : ''}
        </div>
        <div class="deck-bottom">
          ${card.proposedBy ? `<p class="deck-proposed">${esc(card.proposedBy)}</p>` : ''}
          <h3 id="deck-card-title">${esc(card.title)}</h3>
          ${card.place && card.place.name ? `<p>${esc(card.place.name)}</p>` : ''}
        </div>
        <span class="deck-stamp deck-stamp-keep" aria-hidden="true">${esc(T.keep)}</span>
        <span class="deck-stamp deck-stamp-pass" aria-hidden="true">${esc(T.pass)}</span>
      </div>
      <div class="deck-card-body">
        ${card.reason ? `<p class="deck-card-reason">${esc(card.reason)}</p>` : ''}
        ${when}
        ${card.hoursKnown === false ? `<p class="deck-note">${esc(T.hoursUnknown)}</p>` : ''}
        ${card.summary ? `<p class="deck-card-summary">${esc(card.summary)}</p>` : ''}
        ${url ? `<p><a class="deck-open" href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(T.openLink)}</a></p>` : ''}
        ${foot ? `<p class="deck-foot">${foot}</p>` : ''}
      </div>
    </article>`;
  }

  function renderDeck() {
    const { box, stage, pack, cards, at, kept, source, failure } = deck;
    const place = stage.place.name;
    const credit = source
      ? `<p class="hint deck-credit"><a href="${esc(link(source.url) || '#')}" rel="noopener noreferrer" target="_blank">${esc(
          (pack === 'events' ? T.credit : T.creditSights)
            .replace('{name}', source.name)
            .replace('{licence}', source.licence),
        )}</a></p>`
      : `<p class="hint">${esc(failure || '')}</p>`;
    const head = `<div class="deck-head"><h3>${esc(
      (pack === 'events' ? T.deckTitle : T.sightsTitle).replace('{place}', place),
    )}</h3><button type="button" class="link-btn" data-action="deck-close">${esc(T.close)}</button></div>`;
    if (at >= cards.length) {
      // Every card seen: what was kept goes to the plan, shown on its day.
      if (kept) return void closeDeck(true);
      box.innerHTML = `${head}<p class="muted" data-deck-end>${esc(
        (cards.length ? T.deckEnd : pack === 'events' ? T.deckEmpty : T.sightsEmpty).replace('{place}', place),
      )} ${esc(cards.length ? T.noneKept : '')}</p>${credit}`;
      return;
    }
    const card = cards[at];
    box.innerHTML = `${head}
      <div class="deck" tabindex="0" role="group" aria-label="${esc(T.deckHint)}">
        ${cards[at + 1] ? '<div class="deck-under" aria-hidden="true"></div>' : ''}
        ${deckCard(card)}
      </div>
      <div class="deck-actions">
        <button type="button" class="deck-btn deck-pass" data-action="deck-pass" aria-label="${esc(T.passOf.replace('{title}', card.title))}"><span class="deck-disc">${icon('M6 6l12 12M18 6 6 18')}</span>${esc(T.pass)}</button>
        <span class="muted" data-deck-count>${esc(T.deckCount.replace('{n}', at + 1).replace('{total}', cards.length))}</span>
        <button type="button" class="deck-btn deck-keep" data-action="deck-keep" aria-label="${esc(T.keepOf.replace('{title}', card.title))}"><span class="deck-disc">${icon('M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3.2 1.7-2 3.2-3.2 5.3-3.2 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21Z')}</span>${esc(T.keep)}</button>
      </div>
      <p class="hint">${esc(T.deckHint)}</p>${credit}`;
    swipeable(box.querySelector('.deck-card'));
  }

  // A card follows the finger or the mouse; let go far enough to one side, it is kept (right) or passed (left).
  function swipeable(card) {
    let start = null;
    const lean = dx => {
      card.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
      card.dataset.lean = dx > 40 ? 'keep' : dx < -40 ? 'pass' : '';
    };
    card.addEventListener('pointerdown', e => {
      if (e.target.closest('a, input, label') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      start = { x: e.clientX, id: e.pointerId };
      card.setPointerCapture(e.pointerId);
      card.classList.add('dragging');
    });
    card.addEventListener('pointermove', e => {
      if (start && e.pointerId === start.id) lean(e.clientX - start.x);
    });
    const release = e => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      start = null;
      card.classList.remove('dragging');
      if (Math.abs(dx) > Math.min(110, card.offsetWidth / 3)) return void decide(dx > 0);
      card.style.transform = '';
      card.dataset.lean = '';
    };
    card.addEventListener('pointerup', release);
    card.addEventListener('pointercancel', e => {
      if (start && e.pointerId === start.id) {
        start = null;
        card.classList.remove('dragging');
        card.style.transform = '';
        card.dataset.lean = '';
      }
    });
  }

  async function decide(keep) {
    if (!deck || deck.busy) return;
    const current = deck;
    const card = current.cards[current.at];
    const element = current.box.querySelector('.deck-card');
    const chosen = element && element.querySelector('.deck-days input:checked');
    const onDay = chosen ? chosen.value : card.day;
    const base = `/trips/${encodeURIComponent(trip.id)}`;
    current.busy = true;
    let done = true;
    if (card.suggestion) {
      const path = `${base}/suggestions/${encodeURIComponent(card.suggestion.id)}/${keep ? 'keep' : 'pass'}`;
      done = await command(path, keep ? { body: { day: onDay }, auth } : { auth });
    } else if (keep) {
      const visit = {
        title: card.title.slice(0, 120),
        kind: KINDS.includes(card.kind) ? card.kind : 'activity',
        day: onDay,
        time: card.time || null,
        place: card.place && located(card.place) ? card.place : null,
        note: card.summary ? card.summary.slice(0, 2000) : null,
        url: link(card.url),
      };
      done = await command(`${base}/visits`, { body: { visits: [visit] }, auth });
    }
    if (!done) {
      current.busy = false;
      if (element) {
        element.style.transform = '';
        element.dataset.lean = '';
      }
      return;
    }
    if (keep) {
      current.kept += 1;
      show('ok', esc(T.eventKept.replace('{title}', card.title).replace('{day}', short(onDay))));
    } else {
      if (card.suggestion) current.passed = true;
      hide();
    }
    if (element) {
      element.style.transform = '';
      element.classList.add(keep ? 'gone-keep' : 'gone-pass');
      await new Promise(resolve =>
        setTimeout(resolve, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220),
      );
    }
    if (deck !== current) return;
    current.busy = false;
    current.at += 1;
    renderDeck();
    const next = current.box.querySelector('.deck');
    if (next) next.focus({ preventScroll: true });
  }

  oneBody.addEventListener('keydown', e => {
    if (!deck || !(e.target instanceof Element) || !e.target.closest('.trip-deck')) return;
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      decide(e.key === 'ArrowRight');
    }
  });

  async function showCalendar(renew) {
    const box = document.getElementById('calendar-link');
    const path = `/trips/${encodeURIComponent(trip.id)}/calendar-link`;
    const answer = renew
      ? await command(path + '/renew', { auth })
      : await S.call(path, { auth }).then(
          r => (r.status === 200 ? { result: r.data } : null),
          () => null,
        );
    if (!answer) return void (renew || show('error', esc(T.network)));
    const url = new URL(answer.result.url, new URL(S.api).origin).href;
    const webcal = url.replace(/^https?:/, 'webcal:');
    // Google Calendar takes a calendar to follow from its own page, which asks once and adds it to every device of the account;
    // it is the way on Android, whose calendar opens no webcal link. Apple's, Outlook and the others take the webcal link.
    const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;
    const android = /Android/i.test(navigator.userAgent);
    const subscribe = `<a class="pill-btn${android ? '' : ' primary'}" data-calendar="webcal" href="${esc(webcal)}">${esc(T.subscribe)}</a>`;
    const toGoogle = `<a class="pill-btn${android ? ' primary' : ''}" data-calendar="google" href="${esc(google)}" target="_blank" rel="noopener">${esc(T.googleCalendar)}</a>`;
    box.innerHTML = `<div class="trip-copy"><input type="text" id="calendar-url" readonly aria-label="${esc(T.calendar)}" value="${esc(url)}" /><button type="button" class="pill-btn" data-action="copy" data-target="calendar-url">${esc(T.copy)}</button></div>
      <p class="calendar-subscribe">${android ? toGoogle + ' ' + subscribe : subscribe + ' ' + toGoogle}
      <button type="button" class="link-btn" data-action="renew-calendar">${esc(T.renewCalendar)}</button></p>
      <p class="hint">${esc(T.calendarPrivate)}</p>`;
    if (renew) show('ok', esc(T.calendarRenewed));
  }

  // A stage's nights booked outside Akoste: what the members know of it, each part optional.
  oneBody.addEventListener('submit', e => {
    const form = e.target instanceof HTMLFormElement && e.target.dataset.elsewhereForm ? e.target : null;
    if (!form) return;
    e.preventDefault();
    hide();
    const f = new FormData(form);
    const part = name => String(f.get(name) || '').trim() || null;
    const body = { bookedElsewhere: { name: part('name'), address: part('address'), reference: part('reference') } };
    const path = `/trips/${encodeURIComponent(trip.id)}/stages/${encodeURIComponent(form.dataset.elsewhereForm)}`;
    busy(form.querySelector('button[type=submit]'), async () => {
      if (await command(path, { method: 'PATCH', body, auth }))
        await one(trip.id).then(() => show('ok', esc(T.elsewhereSaved)));
    });
  });

  oneBody.addEventListener('click', e => {
    const button = e.target instanceof Element && e.target.closest('button[data-action]');
    if (!button) return;
    const id = button.dataset.id;
    const base = `/trips/${encodeURIComponent(trip.id)}`;
    const then = message => one(trip.id).then(() => message && show('ok', esc(message)));
    hide();
    switch (button.dataset.action) {
      case 'copy': {
        const input = document.getElementById(button.dataset.target);
        input.select();
        return void navigator.clipboard?.writeText(input.value).then(
          () => show('ok', esc(T.copied)),
          () => show('notice', esc(T.copyByHand)),
        );
      }
      case 'deck':
        return void busy(button, () => openDeck(id, button.dataset.pack));
      case 'deck-keep':
        return void decide(true);
      case 'deck-pass':
        return void decide(false);
      case 'deck-close':
        return void closeDeck(true);
      case 'calendar':
        return void busy(button, () => showCalendar(false));
      case 'renew-calendar':
        return void busy(button, () => showCalendar(true));
      case 'renew-invitation':
        if (!confirm(T.confirmRenewInvitation)) return;
        return void busy(button, async () => {
          if (await command(base + '/invitation/renew', { auth })) await then(T.invitationRenewed);
        });
      case 'remove-visit':
        return void busy(button, async () => {
          if (await command(`${base}/visits/${encodeURIComponent(id)}`, { method: 'DELETE', auth }))
            await then(T.visitRemoved);
        });
      case 'remove-stage':
        if (!confirm(T.confirmRemoveStage)) return;
        return void busy(button, async () => {
          if (await command(`${base}/stages/${encodeURIComponent(id)}`, { method: 'DELETE', auth }))
            await then(T.stageRemoved);
        });
      case 'not-elsewhere':
        return void busy(button, async () => {
          if (
            await command(`${base}/stages/${encodeURIComponent(id)}`, {
              method: 'PATCH',
              body: { bookedElsewhere: null },
              auth,
            })
          )
            await then(T.elsewhereRemoved);
        });
      case 'visit-booked': {
        // The reference is optional: an empty answer says booked without one; cancelling the question changes nothing.
        const reference = prompt(T.reservationRefAsk, '');
        if (reference === null) return;
        return void busy(button, async () => {
          const body = { reservation: 'booked', reservationRef: reference.trim() || null };
          if (await command(`${base}/visits/${encodeURIComponent(id)}`, { method: 'PATCH', body, auth }))
            await then(T.visitBooked);
        });
      }
      case 'detach':
        return void busy(button, async () => {
          if (await command(`${base}/stages/${encodeURIComponent(id)}/detach-booking`, { auth })) await then(null);
        });
      case 'remove-member':
        if (!confirm(T.confirmRemoveMember)) return;
        return void busy(button, async () => {
          if (await command(`${base}/members/${encodeURIComponent(id)}/remove`, { auth })) await then(T.memberRemoved);
        });
      case 'leave':
        if (!confirm(T.confirmLeave)) return;
        return void busy(button, async () => {
          if (await command(base + '/leave', { auth })) location.hash = '';
        });
      case 'delete':
        if (!confirm(T.confirmDelete)) return;
        return void busy(button, async () => {
          if (await command(base, { method: 'DELETE', auth })) location.hash = '';
        });
    }
  });

  function route() {
    hide();
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) one(id);
    else list();
  }
  window.addEventListener('hashchange', route);
  route();
})();
