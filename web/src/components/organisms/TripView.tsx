import { BusyButton } from '@web/components/atoms/BusyButton';
import { TripAddVisitForm } from '@web/components/organisms/TripAddVisitForm';
import { TripCalendarLink } from '@web/components/organisms/TripCalendarLink';
import { TripGroup } from '@web/components/organisms/TripGroup';
import { TripProgram } from '@web/components/organisms/TripProgram';
import { TripStages } from '@web/components/organisms/TripStages';
import { TripSteps } from '@web/components/organisms/TripSteps';
import { fill, S, words } from '@web/lib/akoste';
import { daysOf, plural, type Trip } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

/** The end of a trip: the organiser deletes it for the whole group, a member leaves it. */
function TripEnd({ trip, owner }: { trip: Trip; owner: boolean }) {
  const T = words();
  const base = `/trips/${encodeURIComponent(trip.id)}`;
  const end = (path: string, method: string) => async () => {
    const { command, auth } = useTrip.getState();
    if (await command!(path, { method, auth })) location.hash = '';
  };
  const ask = (question: string) => () => (useAlert.getState().hide(), confirm(question));
  return (
    <p class="trip-end">
      {owner ? (
        <BusyButton class="pill-btn danger" data-action="delete" ask={ask(T.confirmDelete)} work={end(base, 'DELETE')}>
          {T.deleteTrip}
        </BusyButton>
      ) : (
        <BusyButton class="pill-btn" data-action="leave" ask={ask(T.confirmLeave)} work={end(base + '/leave', 'POST')}>
          {T.leaveTrip}
        </BusyButton>
      )}
    </p>
  );
}

/**
 * One trip (#<id>), in the order it is prepared: where it stands step by step, its stages (each with its stay and what to do
 * there), its plan day by day with a visit to add by hand, its group, the member's calendar, its end.
 */
export function TripView({ trip, me }: { trip: Trip; me: string | null }) {
  const T = words();
  const days = daysOf(trip.from, trip.to);
  return (
    <>
      <h1>{trip.name}</h1>{' '}
      <p class="lede">
        {fill(T.dates, { from: S().day(trip.from, T.locale), to: S().day(trip.to, T.locale) })} ·{' '}
        {plural(days.length, T.daysCount)}
      </p>{' '}
      <TripSteps trip={trip} /> <TripStages trip={trip} /> <TripProgram trip={trip} /> <TripAddVisitForm trip={trip} />{' '}
      <TripGroup trip={trip} me={me} /> <TripCalendarLink trip={trip} />{' '}
      <TripEnd trip={trip} owner={trip.ownerId === me} />
    </>
  );
}
