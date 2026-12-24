import { useEffect, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { KIND_ICONS, kindOf } from '@web/lib/trip';
import type { PlannedTrip, TripHost } from '@web/lib/tripView';

type Entry = {
  id: string;
  origin: string;
  tripId?: string | null;
  tripName?: string | null;
  title: string;
  kind?: string;
  day: string;
  time?: string | null;
  overlaps?: unknown[];
};

/**
 * The person's own calendar on a trip's dates (ADR 193), beside the trip the assistant's view draws: their entries, and what other
 * trips of theirs hold then, read through the host once the trip is drawn (get_my_calendar), once for each answer; an entry of
 * theirs is attached to this trip on their gesture, said done only once Akoste answered. A trip only planned shows the calendar
 * without the button. Hidden until the read answers, and while nothing was read. The site's page has its own (AgendaBoard), which
 * reads the API and changes the calendar there.
 */
export function TripAgendaBeside({ trip, host }: { trip: PlannedTrip; host: TripHost }) {
  const { t } = host;
  const [others, setOthers] = useState<Entry[] | null>(null);
  const tripId = trip.trip && trip.trip.id;
  useEffect(() => {
    setOthers(null);
    if (!trip.start || !trip.end) return;
    let current = true;
    void host.call<{ items?: Entry[] }>('get_my_calendar', { from: trip.start, to: trip.end }).then(read => {
      if (!current || !read || !Array.isArray(read.items)) return;
      setOthers(read.items.filter(item => item.origin !== 'stage' && item.tripId !== tripId));
    });
    return () => {
      current = false;
    };
  }, [trip]);
  const attach = async (item: Entry) => {
    const outcome = await host.command('attach_calendar_entry_to_trip', { entryId: item.id, tripId });
    if (outcome.refusal) return host.status(t.agendaRefused(outcome.refusal.error));
    setOthers(list => (list ? list.filter(each => each !== item) : list));
    host.status(t.agendaAttached(item.title));
  };
  return (
    <section class="agenda" data-agenda="" hidden={others === null}>
      {others ? (
        <>
          <h2>{t.agenda}</h2>
          <p class="muted">{t.agendaNote}</p>
          {others.length ? (
            <ul class="visits">
              {others.map(item => {
                const kind = kindOf(item);
                return (
                  <li data-entry={item.id} class={`k-${kind}`} key={item.id}>
                    <span class="visit-open">
                      <span class="kind" role="img" aria-label={t.kinds[kind]}>
                        <IconSvg path={KIND_ICONS[kind]} />
                      </span>
                      <span class="when">
                        <b>{item.time || t.allDay}</b>
                        <small>{host.long(item.day)}</small>
                      </span>
                      <span class="what">
                        <span class="title">{item.title}</span>
                        {item.tripName ? <span class="place">{t.agendaOtherTrip(item.tripName)}</span> : null}
                        {item.overlaps && item.overlaps.length ? (
                          <span class="resa needed">{t.agendaOverlap}</span>
                        ) : null}
                      </span>
                    </span>
                    {item.origin === 'entry' && tripId ? (
                      <button type="button" class="route" data-attach={item.id} onClick={() => void attach(item)}>
                        {t.agendaAttach}
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p class="muted">{t.agendaEmpty}</p>
          )}
        </>
      ) : null}
    </section>
  );
}
