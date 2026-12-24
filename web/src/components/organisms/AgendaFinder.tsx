import { useEffect, useRef, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { Button } from '@web/components/atoms/Button';
import { LongText } from '@web/components/molecules/LongText';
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
  summary?: string | null;
  url?: string | null;
  distanceKm?: number | null;
  place?: { name?: string; lat?: number; lng?: number } | null;
  openDays?: { day: string; opens: string | null; closes: string | null }[];
};

export type AgendaFinderCopy = { title: string; where: string; day: string; search: string };

/** A thing to do found: its kind, when, how far; added to the calendar (POST /agenda/entries), or passed. */
function ActivityItem({ item }: { item: Activity }) {
  const T = words();
  const command = useCommand();
  const [state, setState] = useState<'shown' | 'passed' | 'added'>('shown');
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
  const keep = async () => {
    const place = item.place && Number.isFinite(item.place.lat) && Number.isFinite(item.place.lng) ? item.place : null;
    const entry = {
      title: item.title.slice(0, 120),
      kind: isAgendaKind(item.kind) ? item.kind : 'activity',
      day: item.day,
      time: item.time || null,
      place,
      note: item.summary ? item.summary.slice(0, 2000) : null,
      url: httpLink(item.url),
      source: { provider: 'DATAtourisme', externalId: String(item.id) },
    };
    if (!(await command('/agenda/entries', { body: entry, auth: useAgenda.getState().auth }))) return;
    setState('added');
    await useAgenda.getState().load();
  };
  return (
    <li class={`agenda-item k-${kind} planned`} data-activity={item.id}>
      <p class="agenda-line">
        <strong>{item.title}</strong>
      </p>{' '}
      <p class="muted">
        {T.kinds[kind]} · {when}
        {item.distanceKm != null ? ` · ${T.away.replace('{km}', String(item.distanceKm))}` : ''}
      </p>{' '}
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
        <button type="button" class="pill-btn" data-pass={item.id} onClick={() => setState('passed')}>
          {T.pass}
        </button>
      </p>
    </li>
  );
}

type Found = { search: number; activities: Activity[]; source: { name: string; licence: string } };

/** Things to do around a place, on a day (GET /activities), the place found on the map by its name. */
export function AgendaFinder({ copy }: { copy: AgendaFinderCopy }) {
  const T = words();
  const [busy, run] = useBusy();
  const [found, setFound] = useState<Found | null>(null);
  const day = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (day.current) day.current.value = today();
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
    void run(async () => {
      const point = await akosteMap()!.locate(place);
      if (!point) return void show('error', T.placeNotFound.replace('{place}', place));
      const query = `?lat=${point.latitude}&lng=${point.longitude}&place=${encodeURIComponent(place)}&from=${d}&to=${d}&lang=${T.locale.slice(0, 2)}`;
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
    <form id="find-activities" class="auth-card trip-form" aria-labelledby="find-title" onSubmit={submit}>
      <h2 id="find-title">{copy.title}</h2>{' '}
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
      <div id="found" aria-live="polite">
        {found &&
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
