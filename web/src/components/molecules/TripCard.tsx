import { fill, S, words } from '@web/lib/akoste';
import { plural, type TripSummary } from '@web/lib/trip';

/** A trip of the list: its name, its dates, its stages, visits and members, linked to the trip (#<id>). */
export function TripCard({ trip }: { trip: TripSummary }) {
  const T = words();
  return (
    <li>
      <a class="trip-card" href={'#' + trip.id}>
        <span class="trip-name">{trip.name}</span>{' '}
        <span class="muted">
          {fill(T.dates, { from: S().day(trip.from, T.locale), to: S().day(trip.to, T.locale) })}
        </span>{' '}
        <span class="trip-counts">
          {[
            plural(trip.stages, T.stagesCount),
            plural(trip.visits, T.visitsCount),
            plural(trip.members, T.membersCount),
          ].join(' · ')}
        </span>
      </a>
    </li>
  );
}
