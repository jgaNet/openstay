import { useEffect, useRef, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { Button } from '@web/components/atoms/Button';
import { LongText } from '@web/components/molecules/LongText';
import { ProposalSky } from '@web/components/molecules/ProposalSky';
import { TimeChoice, timeIsChosen, windowOf } from '@web/components/molecules/TimeChoice';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { httpLink, isAgendaKind, longDay } from '@web/lib/agenda';
import { S, words } from '@web/lib/akoste';
import { akosteMap } from '@web/lib/akosteMap';
import { failure, today, useAgenda } from '@web/stores/agenda';
import { useAlert } from '@web/stores/alert';

type Activity = {
  id: string;
  pack: 'events' | 'sights';
  title: string;
  kind?: string;
  day: string;
  time?: string | null;
  endTime?: string | null;
  days?: string[];
  summary?: string | null;
  url?: string | null;
  distanceKm?: number | null;
  place?: { name?: string; lat?: number; lng?: number } | null;
  openDays?: { day: string; opens: string | null; closes: string | null }[];
  underway?: boolean;
  weather?: { sky: string; minC: number; maxC: number; rainChance: number | null } | null;
  wet?: boolean;
};

export type AgendaFinderCopy = {
  title: string;
  where: string;
  day: string;
  search: string;
  searching: string;
  /** The place said for « around me », the point the traveller's device gave. */
  here: string;
};

/** What the finder shows while it looks: cards drawn like the things to do it will find, shimmering, and its words for a reader. */
export function ActivitiesLoading({ label }: { label: string }) {
  return (
    <div class="activities-loading" role="status">
      <span class="sr-only">{label}</span>
      <ul class="agenda-items" aria-hidden="true">
        {[0, 1, 2].map(i => (
          <li key={i} class="agenda-item skeleton-card">
            <span class="skeleton skeleton-line" style={{ width: '38%' }} />
            <span class="skeleton skeleton-line big" style={{ width: ['72%', '58%', '66%'][i] }} />
            <span class="skeleton skeleton-line" style={{ width: '88%' }} />
            <span class="skeleton-actions">
              <span class="skeleton skeleton-pill" />
              <span class="skeleton skeleton-pill short" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A thing to do found: its kind, when, how far, its day's weather; added to the calendar (POST /agenda/entries), or passed
 * (POST /agenda/activities/{id}/pass, the storm fresh-proposals): it is not proposed to the person again.
 */
function ActivityItem({ item }: { item: Activity }) {
  const T = words();
  const command = useCommand();
  const [state, setState] = useState<'shown' | 'passed' | 'added'>('shown');
  const row = useRef<HTMLLIElement>(null);
  if (state === 'passed') return null;
  const kind = isAgendaKind(item.kind) ? item.kind : 'activity';
  const added = (
    <p class="pill ok" data-added>
      {T.added.replace('{title}', item.title).replace('{day}', longDay(item.day, T.locale))}
    </p>
  );
  if (state === 'added')
    return (
      <li class={`agenda-item k-${kind} planned`} data-activity={item.id}>
        {added}
      </li>
    );
  const hours = item.pack === 'sights' ? (item.openDays || []).find(o => o.day === item.day) : null;
  const when = [
    longDay(item.day, T.locale),
    item.time,
    hours ? T.open.replace('{opens}', hours.opens || '').replace('{closes}', hours.closes || '') : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const url = httpLink(item.url);
  // The time to keep it at, chosen within its hours that day (the storm fresh-proposals); a set start with no end is kept.
  const span = hours
    ? { opens: hours.opens, closes: hours.closes }
    : { opens: item.time ?? null, closes: item.endTime ?? null };
  const choose = timeIsChosen(span, item.pack === 'sights' ? null : item.time);
  const keep = async () => {
    const input = row.current?.querySelector<HTMLInputElement>('[data-time-choice] input');
    const time = input ? (input.value && input.checkValidity() ? input.value : null) : item.time || null;
    const place = item.place && Number.isFinite(item.place.lat) && Number.isFinite(item.place.lng) ? item.place : null;
    const entry = {
      title: item.title.slice(0, 120),
      kind: isAgendaKind(item.kind) ? item.kind : 'activity',
      day: item.day,
      time,
      place,
      note: item.summary ? item.summary.slice(0, 2000) : null,
      url: httpLink(item.url),
      source: { provider: 'DATAtourisme', externalId: String(item.id) },
      window: windowOf(item),
    };
    if (!(await command('/agenda/entries', { body: entry, auth: useAgenda.getState().auth }))) return;
    setState('added');
    await useAgenda.getState().load();
  };
  const pass = async () => {
    const path = `/agenda/activities/${encodeURIComponent(String(item.id))}/pass`;
    if (!(await command(path, { auth: useAgenda.getState().auth }))) return;
    setState('passed');
  };
  return (
    <li ref={row} class={`agenda-item k-${kind} planned`} data-activity={item.id}>
      <p class="agenda-line">
        <strong>{item.title}</strong>
      </p>{' '}
      <p class="muted">
        {T.kinds[kind]} · {when}
        {item.distanceKm != null ? ` · ${T.away.replace('{km}', String(item.distanceKm))}` : ''}
      </p>{' '}
      <ProposalSky item={item} locale={T.locale} />{' '}
      {choose && <TimeChoice hours={span} value={item.pack === 'sights' ? null : item.time} locale={T.locale} />}{' '}
      {item.summary && <LongText tag="p" class="muted" text={item.summary} />}{' '}
      <p class="agenda-acts">
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer">
            {T.openLink}
          </a>
        )}{' '}
        <BusyButton class="pill-btn primary" data-keep={item.id} ask={() => useAlert.getState().hide()} work={keep}>
          {T.addToCalendar}
        </BusyButton>{' '}
        <BusyButton class="pill-btn" data-pass={item.id} ask={() => useAlert.getState().hide()} work={pass}>
          {T.pass}
        </BusyButton>
      </p>
    </li>
  );
}

type Found = { search: number; activities: Activity[]; source: { name: string; licence: string } };

/**
 * Things to do around a place, on a day (GET /activities), the place found on the map by its name. Asked from the home page
 * (`?place=…&day=…`), the finder is filled in and looks at once, as soon as the page knows who is asking.
 */
export function AgendaFinder({ copy }: { copy: AgendaFinderCopy }) {
  const T = words();
  const [busy, run] = useBusy();
  const [found, setFound] = useState<Found | null>(null);
  const day = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const here = useRef<{ latitude: number; longitude: number } | null>(null);
  useEffect(() => {
    if (day.current) day.current.value = today();
    const asked = new URLSearchParams(location.search);
    // Asked around where the traveller is (`?near=lat,lng`, from « Flâner autour de moi »): that point, today, said as « Autour de
    // moi » until they look for another place.
    const near = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(asked.get('near') || '');
    if (near) here.current = { latitude: Number(near[1]), longitude: Number(near[2]) };
    const place = here.current ? copy.here : (asked.get('place') || '').trim();
    if (!place || !form.current) return;
    (form.current.elements.namedItem('place') as HTMLInputElement).value = place;
    const when = asked.get('day') || '';
    if (day.current && /^\d{4}-\d{2}-\d{2}$/.test(when)) day.current.value = when;
    form.current.scrollIntoView({ block: 'start' });
    const go = () => form.current?.requestSubmit();
    if (useAgenda.getState().auth) return void go();
    return useAgenda.subscribe((state, was) => {
      if (state.auth && !was.auth) go();
    });
  }, []);
  const submit = (e: Event) => {
    e.preventDefault();
    const { auth } = useAgenda.getState();
    if (!auth) return;
    const { show, hide } = useAlert.getState();
    hide();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const place = String(f.get('place') || '').trim();
    const d = String(f.get('day') || '') || today();
    setFound(null);
    void run(async () => {
      const point = here.current && place === copy.here ? here.current : await akosteMap()!.locate(place);
      if (!point) return void show('error', T.placeNotFound.replace('{place}', place));
      const named = place === copy.here ? '' : `&place=${encodeURIComponent(place)}`;
      const query = `?lat=${point.latitude}&lng=${point.longitude}${named}&from=${d}&to=${d}&lang=${T.locale.slice(0, 2)}`;
      const { status, data } = await S()
        .call<any>('/activities' + query, { auth })
        .catch(() => ({ status: 0, data: null }));
      if (status === 401) return void (location.href = '../login/' + S().keep);
      if (status !== 200 || !data) {
        const error = data && data.error;
        return void show('error', (error && T.errors?.[error]) || failure(status));
      }
      setFound(was => ({
        search: (was?.search ?? 0) + 1,
        activities: [
          ...data.events.map((x: Activity) => ({ ...x, pack: 'events' })),
          ...data.sights.map((x: Activity) => ({ ...x, pack: 'sights', time: null })),
        ],
        source: data.source,
      }));
    });
  };
  return (
    <form id="find-activities" ref={form} class="trip-form" aria-labelledby="find-title" onSubmit={submit}>
      <div class="trip-row">
        <div class="field">
          <label for="find-place">{copy.where}</label>
          <input
            type="text"
            id="find-place"
            name="place"
            required
            maxLength={120}
            autocomplete="off"
            placeholder="La Rochelle"
          />
        </div>{' '}
        <div class="field">
          <label for="find-day">{copy.day}</label>
          <input type="date" id="find-day" name="day" required ref={day} />
        </div>
      </div>{' '}
      <Button type="submit" class="pill-btn primary" busy={busy}>
        {copy.search}
      </Button>{' '}
      <div id="found" aria-live="polite" aria-busy={busy ? 'true' : 'false'}>
        {busy && <ActivitiesLoading label={copy.searching} />}
        {!busy &&
          found &&
          (found.activities.length ? (
            <>
              <ul class="agenda-items">
                {found.activities.map(item => (
                  <ActivityItem key={`${found.search}-${item.pack}-${item.id}`} item={item} />
                ))}
              </ul>{' '}
              <p class="hint">
                {T.credit.replace('{name}', found.source.name).replace('{licence}', found.source.licence)}
              </p>
            </>
          ) : (
            <p class="muted">{T.nothingFound}</p>
          ))}
      </div>
    </form>
  );
}
