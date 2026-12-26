import { Button } from '@web/components/atoms/Button';
import { useBusy } from '@web/hooks/useBusy';
import { KINDS, longDay } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { locate } from '@web/lib/akosteMap';
import { daysOf, RESERVATIONS, type Trip } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

/**
 * A place to visit added to the plan by hand, on a day of the trip, its place found on the map by its name when it can be. Said in
 * the sheet of what to add: its title, its day and its time first; the rest, each part optional, folded under « Plus de détails ».
 */
export function TripAddVisitForm({ trip, day }: { trip: Trip; day: string | null }) {
  const T = words();
  const [busy, run] = useBusy();
  const days = daysOf(trip.from, trip.to);
  const submit = (e: Event) => {
    e.preventDefault();
    useAlert.getState().hide();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const text = (name: string) => String(f.get(name) || '').trim() || null;
    const duration = text('duration');
    const place = text('place');
    const visit: Record<string, unknown> = {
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
    void run(async () => {
      // The place's point, found by its name, for its route and the day's map: the visit is added without it when none is found.
      const at = place ? await locate(place) : null;
      if (at) visit.place = { name: place, lat: at.latitude, lng: at.longitude };
      const { command, auth, reread } = useTrip.getState();
      if (await command!(`/trips/${encodeURIComponent(trip.id)}/visits`, { body: { visits: [visit] }, auth })) {
        useTrip.getState().closeSheet();
        await reread(T.visitAdded);
      }
    });
  };
  return (
    <form class="trip-form" id="add-visit" aria-label={T.addVisit} onSubmit={submit}>
      <div class="field">
        <label for="visit-title">{T.visitTitle}</label>
        <input type="text" id="visit-title" name="title" required maxLength={200} />
      </div>{' '}
      <div class="trip-row">
        <div class="field">
          <label for="visit-day">{T.visitDay}</label>
          <select id="visit-day" name="day" defaultValue={day ?? days[0]}>
            {days.map(d => (
              <option key={d} value={d}>
                {longDay(d, T.locale)}
              </option>
            ))}
          </select>
        </div>{' '}
        <div class="field">
          <label for="visit-time">{T.visitTime}</label>
          <input type="time" id="visit-time" name="time" />
        </div>
      </div>{' '}
      <details class="trip-form-more">
        <summary>{T.moreDetails}</summary>
        <div class="field">
          <label for="visit-kind">{T.visitKind}</label>
          <select id="visit-kind" name="kind">
            {KINDS.map(kind => (
              <option key={kind} value={kind} selected={kind === 'other'}>
                {T.kinds[kind]}
              </option>
            ))}
          </select>
        </div>{' '}
        <div class="field">
          <label for="visit-duration">{T.visitDuration}</label>
          <input type="number" id="visit-duration" name="duration" min="1" max="1440" inputMode="numeric" />
        </div>{' '}
        <div class="field">
          <label for="visit-place">{T.visitPlace}</label>
          <input type="text" id="visit-place" name="place" maxLength={200} />
        </div>{' '}
        <div class="field">
          <label for="visit-note">{T.visitNote}</label>
          <textarea id="visit-note" name="note" rows={2} maxLength={2000} />
        </div>{' '}
        <div class="field">
          <label for="visit-url">{T.visitUrl}</label>
          <input type="url" id="visit-url" name="url" placeholder="https://" />
        </div>{' '}
        <div class="trip-row">
          <div class="field">
            <label for="visit-reservation">{T.visitReservation}</label>
            <select id="visit-reservation" name="reservation">
              {RESERVATIONS.map(each => (
                <option key={each} value={each} selected={each === 'none'}>
                  {T.reservations[each]}
                </option>
              ))}
            </select>
          </div>{' '}
          <div class="field">
            <label for="visit-reservation-ref">{T.visitReservationRef}</label>
            <input type="text" id="visit-reservation-ref" name="reservationRef" maxLength={120} />
          </div>
        </div>
      </details>{' '}
      <Button type="submit" class="pill-btn primary" busy={busy}>
        {T.addVisitSend}
      </Button>
    </form>
  );
}
