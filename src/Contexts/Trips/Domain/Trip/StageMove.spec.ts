import { Trip } from './Trip';
import { planStageMove } from './StageMove';

/**
 * A stage moved in one call (ADR 228, storm reschedule-a-stage): the other stages kept, shifted or adjusted, the trip's days widened
 * when asked, the visits of the moved stages' nights moved with them; whole or refused whole, by name; asked twice, nothing the second
 * time; the preview is the move.
 */
const AT = new Date('2027-05-01T10:00:00Z');
const OWNER = 'owner-1';

/** Provence: Avignon 10–13, Aix 13–16, Nice 16–19, the trip from the 10th to the 20th, a visit on a night of each stage. */
function provence() {
  const trip = Trip.plan({
    ownerId: OWNER,
    name: 'Provence',
    from: '2027-05-10',
    to: '2027-05-20',
    stages: [
      { place: { name: 'Avignon' }, checkIn: '2027-05-10', checkOut: '2027-05-13' },
      { place: { name: 'Aix' }, checkIn: '2027-05-13', checkOut: '2027-05-16' },
      { place: { name: 'Nice' }, checkIn: '2027-05-16', checkOut: '2027-05-19' },
    ],
    invitation: 'invite-1',
    calendarSecret: 'secret-1',
    at: AT,
  }).data! as Trip;
  trip.addVisits({
    by: OWNER,
    visits: [
      { title: 'Palais des Papes', day: '2027-05-11' },
      { title: 'Cours Mirabeau', day: '2027-05-14' },
      { title: 'Promenade des Anglais', day: '2027-05-17' },
    ],
    at: AT,
  });
  trip.pullDomainEvents();
  const [avignon, aix, nice] = trip.toSnapshot().stages;
  return { trip, avignon, aix, nice };
}

const spans = (trip: Trip) =>
  trip.toSnapshot().stages.map(s => `${s.place.name} ${s.checkIn.slice(8)}-${s.checkOut.slice(8)}`);
const days = (trip: Trip) => Object.fromEntries(trip.toSnapshot().visits.map(v => [v.title, v.day.slice(8)]));
const names = (trip: Trip) => trip.pullDomainEvents().map(event => event.name);
const refusal = (result: { error?: unknown }) => (result.error as { type: string }).type;

describe('Rescheduling a stage', () => {
  it('shift: moves the stages after it by as much as its departure moved, their visits with them, and records one StageRescheduled', () => {
    const { trip, aix } = provence();
    const moved = trip.rescheduleStage({
      by: OWNER,
      stageId: aix.id,
      checkIn: '2027-05-14',
      following: 'shift',
      at: AT,
    });
    expect(moved.isSuccess()).toBe(true);
    expect(spans(trip)).toEqual(['Avignon 10-13', 'Aix 14-17', 'Nice 17-20']);
    expect(days(trip)).toEqual({ 'Palais des Papes': '11', 'Cours Mirabeau': '15', 'Promenade des Anglais': '18' });
    expect(names(trip)).toEqual(['StageRescheduledEvent']);
  });

  it('keep: moves only the stage, and refuses a move onto another stage as StagesOverlap, moving nothing', () => {
    const { trip, nice } = provence();
    expect(
      trip
        .rescheduleStage({ by: OWNER, stageId: nice.id, checkIn: '2027-05-17', following: 'keep', at: AT })
        .isSuccess(),
    ).toBe(true);
    expect(spans(trip)).toEqual(['Avignon 10-13', 'Aix 13-16', 'Nice 17-20']);
    const { trip: other, aix } = provence();
    const refused = other.rescheduleStage({ by: OWNER, stageId: aix.id, checkIn: '2027-05-14', at: AT });
    expect(refusal(refused)).toBe('StagesOverlap');
    expect(spans(other)).toEqual(['Avignon 10-13', 'Aix 13-16', 'Nice 16-19']);
    expect(names(other)).toEqual([]);
  });

  it('adjust: the stage before ends on its new arrival and the stage after starts on its new departure; the trip keeps its days', () => {
    const { trip, aix } = provence();
    trip.rescheduleStage({
      by: OWNER,
      stageId: aix.id,
      checkIn: '2027-05-12',
      checkOut: '2027-05-17',
      following: 'adjust',
      at: AT,
    });
    expect(spans(trip)).toEqual(['Avignon 10-12', 'Aix 12-17', 'Nice 17-19']);
    expect(trip.toSnapshot()).toMatchObject({ from: '2027-05-10', to: '2027-05-20' });
  });

  it('adjust: refuses a neighbour left with no night as StageTooShort', () => {
    const { trip, aix } = provence();
    const refused = trip.rescheduleStage({
      by: OWNER,
      stageId: aix.id,
      checkIn: '2027-05-10',
      following: 'adjust',
      at: AT,
    });
    expect(refusal(refused)).toBe('StageTooShort');
    expect(spans(trip)).toEqual(['Avignon 10-13', 'Aix 13-16', 'Nice 16-19']);
  });

  it('refuses a stage outside the trip as StageOutsideTrip, and widens the trip when asked', () => {
    const { trip, nice } = provence();
    expect(refusal(trip.rescheduleStage({ by: OWNER, stageId: nice.id, checkIn: '2027-05-19', at: AT }))).toBe(
      'StageOutsideTrip',
    );
    const widened = trip.rescheduleStage({
      by: OWNER,
      stageId: nice.id,
      checkIn: '2027-05-19',
      extendTrip: true,
      at: AT,
    });
    expect(widened.data!.tripDays).toEqual({
      before: { from: '2027-05-10', to: '2027-05-20' },
      after: { from: '2027-05-10', to: '2027-05-22' },
    });
    expect(trip.toSnapshot()).toMatchObject({ to: '2027-05-22' });
  });

  it('keeps the visits on their day when asked; a visit the move would leave outside the trip is refused as VisitOutsideTrip', () => {
    const { trip, aix } = provence();
    trip.rescheduleStage({
      by: OWNER,
      stageId: aix.id,
      checkIn: '2027-05-14',
      following: 'shift',
      moveVisits: false,
      at: AT,
    });
    expect(days(trip)).toEqual({ 'Palais des Papes': '11', 'Cours Mirabeau': '14', 'Promenade des Anglais': '17' });
    // A move keeps every visit within the trip's days; the rule still refuses one that would not be.
    const { trip: other, nice } = provence();
    const kept = other.toSnapshot();
    const away = planStageMove(
      { ...kept, visits: [{ ...kept.visits[2], day: '2027-05-21' }] },
      { stageId: nice.id, checkIn: '2027-05-17', moveVisits: false },
    );
    expect(refusal(away)).toBe('VisitOutsideTrip');
  });

  it('never moves a stage with a live Akoste booking, nor one the move would move: BookingDatesDiffer, nothing moved', () => {
    const { trip, aix, nice } = provence();
    expect(
      trip.takeBooking({
        booking: { bookingId: 'b-nice', travellerId: OWNER, checkIn: nice.checkIn, checkOut: nice.checkOut },
        at: AT,
      }),
    ).toBe(true);
    trip.pullDomainEvents();
    expect(
      refusal(trip.rescheduleStage({ by: OWNER, stageId: aix.id, checkIn: '2027-05-14', following: 'shift', at: AT })),
    ).toBe('BookingDatesDiffer');
    expect(refusal(trip.rescheduleStage({ by: OWNER, stageId: nice.id, checkIn: '2027-05-17', at: AT }))).toBe(
      'BookingDatesDiffer',
    );
    expect(spans(trip)).toEqual(['Avignon 10-13', 'Aix 13-16', 'Nice 16-19']);
    expect(names(trip)).toEqual([]);
  });

  it('asked twice with the same dates, moves nothing and records nothing the second time', () => {
    const { trip, aix } = provence();
    const move = { by: OWNER, stageId: aix.id, checkIn: '2027-05-14', following: 'shift' as const, at: AT };
    trip.rescheduleStage(move);
    names(trip);
    const again = trip.rescheduleStage(move);
    expect(again.isSuccess()).toBe(true);
    expect(again.data!.stagesMoved).toEqual([]);
    expect(spans(trip)).toEqual(['Avignon 10-13', 'Aix 14-17', 'Nice 17-20']);
    expect(names(trip)).toEqual([]);
  });

  it('the preview answers what the move does, with nothing changed', () => {
    const { trip, aix } = provence();
    const before = trip.toSnapshot();
    const input = { stageId: aix.id, checkIn: '2027-05-12', checkOut: '2027-05-17', following: 'adjust' as const };
    const preview = planStageMove(before, input);
    expect(trip.toSnapshot()).toEqual(before);
    const moved = trip.rescheduleStage({ ...input, by: OWNER, at: AT });
    expect(moved.data).toEqual(preview.data);
    expect(preview.data!.stages.map(s => [s.checkIn, s.checkOut])).toEqual(
      trip.toSnapshot().stages.map(s => [s.checkIn, s.checkOut]),
    );
  });

  it('is refused to someone who is not a member, as for any change', () => {
    const { trip, aix } = provence();
    expect(refusal(trip.rescheduleStage({ by: 'stranger', stageId: aix.id, checkIn: '2027-05-14', at: AT }))).toBe(
      'NotATripMember',
    );
  });
});
