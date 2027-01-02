import { Trip } from './Trip';
import { renderTripCalendar } from './TripCalendar';

/**
 * A traveller's trip (ADR 179, storm trips): planned with or without stages, shared by its invitation, every member an editor and its
 * owner alone removing, renewing and deleting; a stage follows its booking without erasing anything; a visit falls on a day of the trip.
 */
const AT = new Date('2027-07-01T10:00:00Z');
const OWNER = 'owner-1';
const FRIEND = 'friend-1';
let secret = 0;
const next = () => `secret-${++secret}`;

const severalStages = () =>
  Trip.plan({
    ownerId: OWNER,
    name: 'Atlantic coast',
    stages: [
      { place: { name: 'La Rochelle', lat: 46.16, lng: -1.15 }, checkIn: '2027-07-10', checkOut: '2027-07-13' },
      { place: { name: 'Île de Ré' }, checkIn: '2027-07-13', checkOut: '2027-07-15' },
    ],
    invitation: 'invite-1',
    calendarSecret: next(),
    at: AT,
  });

const planned = () => {
  const trip = severalStages().data! as Trip;
  trip.pullDomainEvents();
  return trip;
};

const names = (trip: Trip) => trip.pullDomainEvents().map(event => event.name);
const refusal = (result: { isFailure(): boolean; error?: unknown }) =>
  (result as { error: { type: string } }).error.type;

describe('Trip: planning', () => {
  it('keeps a planned trip in one go, its days those of its stages, its owner its first member, and records TripCreated', () => {
    const result = severalStages();
    expect(result.isSuccess()).toBe(true);
    const trip = result.data as Trip;
    expect(trip.toSnapshot()).toMatchObject({
      name: 'Atlantic coast',
      ownerId: OWNER,
      from: '2027-07-10',
      to: '2027-07-15',
      members: [{ accountId: OWNER }],
      deleted: false,
      version: 0,
    });
    expect(trip.toSnapshot().stages.map(s => s.place.name)).toEqual(['La Rochelle', 'Île de Ré']);
    expect(names(trip)).toEqual(['TripCreatedEvent']);
  });

  it('plans a stay with its days and no stage', () => {
    const trip = Trip.plan({
      ownerId: OWNER,
      name: 'Lyon',
      from: '2027-05-01',
      to: '2027-05-04',
      invitation: 'i',
      calendarSecret: 's',
      at: AT,
    });
    expect(trip.isSuccess()).toBe(true);
  });

  it.each([
    [{ name: ' ' }, 'InvalidTripName'],
    [{ name: 'x'.repeat(121) }, 'InvalidTripName'],
    [{ from: '2027-05-04', to: '2027-05-01' }, 'InvalidTripDates'],
    [{ from: null, to: null, stages: [] }, 'InvalidTripDates'],
    [{ from: '2027-05-01', to: '2027-07-01' }, 'TripTooLong'],
    [{ stages: [{ place: { name: '' }, checkIn: '2027-05-01', checkOut: '2027-05-02' }] }, 'InvalidStage'],
    [{ stages: [{ place: { name: 'Nice' }, checkIn: '2027-05-02', checkOut: '2027-05-02' }] }, 'InvalidStage'],
    [
      { stages: [{ place: { name: 'Nice', lat: 95, lng: 7 }, checkIn: '2027-05-01', checkOut: '2027-05-02' }] },
      'InvalidStage',
    ],
    [
      {
        stages: [
          { place: { name: 'Nice' }, checkIn: '2027-05-01', checkOut: '2027-05-04' },
          { place: { name: 'Menton' }, checkIn: '2027-05-03', checkOut: '2027-05-05' },
        ],
      },
      'StagesOverlap',
    ],
    [
      {
        from: '2027-05-01',
        to: '2027-05-03',
        stages: [{ place: { name: 'Nice' }, checkIn: '2027-05-02', checkOut: '2027-05-05' }],
      },
      'StageOutsideTrip',
    ],
  ])('refuses %j as %s', (input, type) => {
    const result = Trip.plan({ ownerId: OWNER, name: 'Trip', invitation: 'i', calendarSecret: 's', at: AT, ...input });
    expect(result.isFailure()).toBe(true);
    expect(refusal(result)).toBe(type);
  });

  it('refuses a 21st stage, TooManyStages', () => {
    const stages = Array.from({ length: 21 }, (_, i) => ({
      place: { name: `Stop ${i}` },
      checkIn: `2027-05-${String(i + 1).padStart(2, '0')}`,
      checkOut: `2027-05-${String(i + 2).padStart(2, '0')}`,
    }));
    expect(
      refusal(Trip.plan({ ownerId: OWNER, name: 'Long', stages, invitation: 'i', calendarSecret: 's', at: AT })),
    ).toBe('TooManyStages');
  });
});

describe('Trip: members', () => {
  it('lets anyone with the invitation join, once, with a calendar link of their own; to anyone else it refuses NotATripMember', () => {
    const trip = planned();
    expect(trip.addVisits({ by: FRIEND, visits: [{ title: 'Port', day: '2027-07-11' }], at: AT }).isFailure()).toBe(
      true,
    );
    expect(refusal(trip.addVisits({ by: FRIEND, visits: [{ title: 'Port', day: '2027-07-11' }], at: AT }))).toBe(
      'NotATripMember',
    );

    expect(trip.join({ accountId: FRIEND, invitation: 'wrong', calendarSecret: next(), at: AT }).isFailure()).toBe(
      true,
    );
    expect(
      trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: 'friend-cal', at: AT }).isSuccess(),
    ).toBe(true);
    expect(trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: 'again', at: AT }).isSuccess()).toBe(
      true,
    );
    expect(names(trip)).toEqual(['MemberJoinedEvent']);
    expect(trip.toSnapshot().members.find(m => m.accountId === FRIEND)?.calendarSecret).toBe('friend-cal');
    expect(trip.addVisits({ by: FRIEND, visits: [{ title: 'Port', day: '2027-07-11' }], at: AT }).isSuccess()).toBe(
      true,
    );
  });

  it('holds 20 members at most, TripFull', () => {
    const trip = planned();
    for (let i = 0; i < 19; i++)
      trip.join({ accountId: `m${i}`, invitation: 'invite-1', calendarSecret: next(), at: AT });
    expect(
      refusal(trip.join({ accountId: 'one-too-many', invitation: 'invite-1', calendarSecret: next(), at: AT })),
    ).toBe('TripFull');
  });

  it('lets only the owner remove a member, renew the invitation or delete the trip, NotTheTripOwner; the owner does not leave', () => {
    const trip = planned();
    trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: next(), at: AT });
    trip.pullDomainEvents();
    expect(refusal(trip.renewInvitation({ by: FRIEND, invitation: 'new', at: AT }))).toBe('NotTheTripOwner');
    expect(refusal(trip.removeMember({ by: FRIEND, accountId: OWNER, at: AT }))).toBe('NotTheTripOwner');
    expect(refusal(trip.delete({ by: FRIEND, at: AT }))).toBe('NotTheTripOwner');
    expect(refusal(trip.leave({ by: OWNER, at: AT }))).toBe('OwnerCannotLeave');

    expect(trip.renewInvitation({ by: OWNER, invitation: 'invite-2', at: AT }).data).toBe('invite-2');
    expect(trip.join({ accountId: 'late', invitation: 'invite-1', calendarSecret: next(), at: AT }).isFailure()).toBe(
      true,
    );
    expect(trip.removeMember({ by: OWNER, accountId: FRIEND, at: AT }).isSuccess()).toBe(true);
    expect(trip.isMember(FRIEND)).toBe(false);
    expect(trip.delete({ by: OWNER, at: AT }).isSuccess()).toBe(true);
    expect(names(trip)).toEqual(['InvitationRenewedEvent', 'TripMemberRemovedEvent', 'TripDeletedEvent']);
    expect(trip.isMember(OWNER)).toBe(false);
  });

  it('lets a member leave and renew their own calendar link', () => {
    const trip = planned();
    trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: 'old', at: AT });
    expect(trip.renewCalendarLink({ by: FRIEND, calendarSecret: 'new', at: AT }).data).toBe('new');
    expect(trip.leave({ by: FRIEND, at: AT }).isSuccess()).toBe(true);
    expect(trip.isMember(FRIEND)).toBe(false);
  });
});

describe('Trip: where each member sets out from and goes after (the storm journey-ends)', () => {
  it('keeps each member their own start and end places, replaced, kept or forgotten, and records JourneyEndsSet', () => {
    const trip = planned();
    trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: 'c', at: AT });
    trip.pullDomainEvents();
    const set = trip.setJourneyEnds({
      by: OWNER,
      startPlace: { name: ' Rennes ', lat: 48.11, lng: -1.68 },
      endPlace: { name: 'Nantes' },
      at: AT,
    });
    expect(set.data).toEqual({
      startPlace: { name: 'Rennes', lat: 48.11, lng: -1.68 },
      startMode: null,
      startTime: null,
      endPlace: { name: 'Nantes', lat: null, lng: null },
      endMode: null,
      endTime: null,
    });
    const events = trip.pullDomainEvents();
    expect(events.map(e => e.name)).toEqual(['JourneyEndsSetEvent']);
    expect(events[0].payload).toMatchObject({ by: OWNER, startPlace: 'Rennes', endPlace: 'Nantes' });
    // Left out keeps it, null forgets it; the companion's stay theirs.
    trip.setJourneyEnds({ by: FRIEND, startPlace: { name: 'Lille' }, at: AT });
    expect(
      trip.setJourneyEnds({ by: OWNER, endPlace: null, startMode: 'train', startTime: '07:45', at: AT }).data,
    ).toEqual({
      startPlace: { name: 'Rennes', lat: 48.11, lng: -1.68 },
      startMode: 'train',
      startTime: '07:45',
      endPlace: null,
      endMode: null,
      endTime: null,
    });
    const members = trip.toSnapshot().members;
    expect(members.find(m => m.accountId === FRIEND)).toMatchObject({ startPlace: { name: 'Lille' }, endPlace: null });
    // A snapshot round trip keeps them.
    expect(Trip.fromSnapshot(trip.toSnapshot()).toSnapshot().members).toEqual(members);
  });

  it('refuses a place with no name or half a point, InvalidJourneyEnd, and a stranger, NotATripMember', () => {
    const trip = planned();
    expect(trip.setJourneyEnds({ by: OWNER, startPlace: { name: '  ' }, at: AT }).error?.type).toBe(
      'InvalidJourneyEnd',
    );
    expect(trip.setJourneyEnds({ by: OWNER, endPlace: { name: 'Nantes', lat: 47 }, at: AT }).error?.type).toBe(
      'InvalidJourneyEnd',
    );
    expect(trip.setJourneyEnds({ by: 'stranger', startPlace: { name: 'Rennes' }, at: AT }).error?.type).toBe(
      'NotATripMember',
    );
    expect(trip.setJourneyEnds({ by: OWNER, startMode: 'rocket', at: AT }).error?.type).toBe('InvalidJourneyEnd');
    expect(trip.setJourneyEnds({ by: OWNER, endTime: '25:00', at: AT }).error?.type).toBe('InvalidJourneyEnd');
    expect(trip.pullDomainEvents()).toEqual([]);
  });
});

describe('Trip: companions invited by email (ADR 237)', () => {
  it('lets a member invite, ten a day, keeping when and not whom; a stranger, NotATripMember; a full trip, TripFull', () => {
    const trip = planned();
    const day = (n: number, hour = 10) => new Date(`2027-07-0${n}T${String(hour).padStart(2, '0')}:00:00Z`);
    const ids = Array.from({ length: 10 }, (_, i) =>
      trip.inviteCompanion({ by: OWNER, email: `friend${i}@example.com`, at: day(2, 8 + i) }),
    );
    expect(ids.every(id => id.isSuccess())).toBe(true);
    const events = trip.pullDomainEvents();
    expect(events.map(e => e.name)).toEqual(Array(10).fill('CompanionInvitedEvent'));
    expect(events[0].payload).toMatchObject({
      tripId: trip.id,
      by: OWNER,
      email: 'friend0@example.com',
      tripName: 'Atlantic coast',
      invitation: 'invite-1',
      id: ids[0].data,
    });
    expect(refusal(trip.inviteCompanion({ by: OWNER, email: 'eleven@example.com', at: day(2, 23) }))).toBe(
      'TooManyInvitations',
    );
    // The next day, again; the trip keeps when it sent its last ten, never an address.
    expect(trip.inviteCompanion({ by: OWNER, email: 'friend0@example.com', at: day(3) }).isSuccess()).toBe(true);
    const kept = trip.toSnapshot();
    expect(kept.invitationsSent).toHaveLength(10);
    expect(JSON.stringify(kept)).not.toContain('friend');
    expect(refusal(trip.inviteCompanion({ by: 'stranger', email: 'a@example.com', at: day(3) }))).toBe(
      'NotATripMember',
    );
    for (let i = 1; i < 20; i++) {
      trip.join({ accountId: `member-${i}`, invitation: 'invite-1', calendarSecret: next(), at: day(3) });
    }
    expect(refusal(trip.inviteCompanion({ by: OWNER, email: 'b@example.com', at: day(4) }))).toBe('TripFull');
  });
});

describe('Trip: stages', () => {
  it('adds, changes and removes stages within the trip, sharing no night', () => {
    const trip = Trip.plan({
      ownerId: OWNER,
      name: 'Alps',
      from: '2027-02-01',
      to: '2027-02-10',
      invitation: 'i',
      calendarSecret: 's',
      at: AT,
    }).data as Trip;
    trip.pullDomainEvents();
    const id = trip.addStage({
      by: OWNER,
      place: { name: 'Chamonix' },
      checkIn: '2027-02-01',
      checkOut: '2027-02-04',
      at: AT,
    }).data!;
    expect(
      refusal(
        trip.addStage({ by: OWNER, place: { name: 'Annecy' }, checkIn: '2027-02-03', checkOut: '2027-02-05', at: AT }),
      ),
    ).toBe('StagesOverlap');
    expect(
      refusal(
        trip.addStage({ by: OWNER, place: { name: 'Annecy' }, checkIn: '2027-02-09', checkOut: '2027-02-12', at: AT }),
      ),
    ).toBe('StageOutsideTrip');
    expect(trip.changeStage({ by: OWNER, stageId: id, checkOut: '2027-02-03', at: AT }).isSuccess()).toBe(true);
    expect(trip.removeStage({ by: OWNER, stageId: id, at: AT }).isSuccess()).toBe(true);
    expect(names(trip)).toEqual(['StageAddedEvent', 'StageChangedEvent', 'StageRemovedEvent']);
  });
});

describe('Trip: the guide of a stage', () => {
  it('keeps what is worth knowing at a stage, trimmed, until it is cleared; longer than 8000 characters, refused InvalidStage', () => {
    const trip = planned();
    const [rochelle] = trip.toSnapshot().stages;
    expect(rochelle.guide).toBeNull();
    const guide = (text: string | null) => trip.changeStage({ by: OWNER, stageId: rochelle.id, guide: text, at: AT });
    expect(guide('  Le Vieux-Port.\r\nGoûter les huîtres de Marennes.  ').isSuccess()).toBe(true);
    expect(trip.toSnapshot().stages[0].guide).toBe('Le Vieux-Port.\nGoûter les huîtres de Marennes.');
    expect(names(trip)).toEqual(['StageChangedEvent']);
    // Changing something else keeps it; its dates and place are untouched by it.
    trip.changeStage({ by: OWNER, stageId: rochelle.id, place: { name: 'La Rochelle (Vieux-Port)' }, at: AT });
    expect(trip.toSnapshot().stages[0]).toMatchObject({
      guide: 'Le Vieux-Port.\nGoûter les huîtres de Marennes.',
      checkIn: '2027-07-10',
      checkOut: '2027-07-13',
    });
    expect(refusal(guide('x'.repeat(8001)))).toBe('InvalidStage');
    expect(trip.toSnapshot().stages[0].guide).toBe('Le Vieux-Port.\nGoûter les huîtres de Marennes.');
    expect(guide('x'.repeat(8000)).isSuccess()).toBe(true);
    // Empty or null clears it.
    expect(guide('   ').isSuccess()).toBe(true);
    expect(trip.toSnapshot().stages[0].guide).toBeNull();
    // Only a member writes it.
    expect(refusal(trip.changeStage({ by: 'stranger', stageId: rochelle.id, guide: 'Hi', at: AT }))).toBe(
      'NotATripMember',
    );
  });
});

describe('Trip: bookings', () => {
  const booking = { bookingId: 'b-1', travellerId: OWNER, checkIn: '2027-07-10', checkOut: '2027-07-13' };

  it('attaches a booking of the caller to a stage of its dates, once; NotYourBooking, BookingDatesDiffer, BookingAlreadyAttached', () => {
    const trip = planned();
    const [first, second] = trip.toSnapshot().stages;
    expect(
      refusal(
        trip.attachBooking({ by: OWNER, stageId: first.id, booking: { ...booking, travellerId: FRIEND }, at: AT }),
      ),
    ).toBe('NotYourBooking');
    expect(refusal(trip.attachBooking({ by: OWNER, stageId: second.id, booking, at: AT }))).toBe('BookingDatesDiffer');
    expect(trip.attachBooking({ by: OWNER, stageId: first.id, booking, at: AT }).isSuccess()).toBe(true);
    expect(names(trip)).toEqual(['BookingAttachedEvent']);
    const moved = { ...booking, checkIn: '2027-07-13', checkOut: '2027-07-15' };
    expect(refusal(trip.attachBooking({ by: OWNER, stageId: second.id, booking: moved, at: AT }))).toBe(
      'BookingAlreadyAttached',
    );
    expect(trip.detachBooking({ by: OWNER, stageId: first.id, at: AT }).isSuccess()).toBe(true);
    expect(names(trip)).toEqual(['BookingDetachedEvent']);
  });

  it("takes a booking made for a stage's dates by a member, once, and nothing else", () => {
    const trip = planned();
    expect(trip.takeBooking({ booking: { ...booking, travellerId: 'stranger' }, at: AT })).toBe(false);
    expect(trip.takeBooking({ booking: { ...booking, checkOut: '2027-07-12' }, at: AT })).toBe(false);
    expect(trip.takeBooking({ booking, at: AT })).toBe(true);
    expect(trip.takeBooking({ booking, at: AT })).toBe(false);
    expect(trip.toSnapshot().stages[0].bookingId).toBe('b-1');
    expect(names(trip)).toEqual(['BookingAttachedEvent']);
  });

  it('says a stage is booked elsewhere, never beside a live Akoste booking, which replaces it; such a stage takes no booking', () => {
    const trip = planned();
    const [first, second] = trip.toSnapshot().stages;
    const away = { name: ' Hôtel du Port ', address: null, reference: 'R-7' };
    expect(trip.changeStage({ by: OWNER, stageId: second.id, bookedElsewhere: away, at: AT }).isSuccess()).toBe(true);
    expect(trip.toSnapshot().stages[1].bookedElsewhere).toEqual({
      name: 'Hôtel du Port',
      address: null,
      reference: 'R-7',
    });
    expect(names(trip)).toEqual(['StageChangedEvent']);
    // Its place or dates change, and it stays booked elsewhere.
    trip.changeStage({ by: OWNER, stageId: second.id, place: { name: 'Saint-Martin-de-Ré' }, at: AT });
    expect(trip.toSnapshot().stages[1].bookedElsewhere?.name).toBe('Hôtel du Port');
    // A booking for its dates does not attach itself to it.
    const there = { bookingId: 'b-2', travellerId: OWNER, checkIn: '2027-07-13', checkOut: '2027-07-15' };
    expect(trip.takeBooking({ booking: there, at: AT })).toBe(false);
    // Said to be booked with nothing more is enough; too long a part is refused.
    expect(trip.changeStage({ by: OWNER, stageId: first.id, bookedElsewhere: {}, at: AT }).isSuccess()).toBe(true);
    expect(trip.toSnapshot().stages[0].bookedElsewhere).toEqual({ name: null, address: null, reference: null });
    expect(
      refusal(
        trip.changeStage({ by: OWNER, stageId: first.id, bookedElsewhere: { address: 'x'.repeat(201) }, at: AT }),
      ),
    ).toBe('InvalidStage');
    // Attaching an Akoste booking replaces it; then the stage is not booked elsewhere as well.
    expect(trip.attachBooking({ by: OWNER, stageId: first.id, booking, at: AT }).isSuccess()).toBe(true);
    expect(trip.toSnapshot().stages[0]).toMatchObject({ bookingId: 'b-1', bookedElsewhere: null });
    expect(refusal(trip.changeStage({ by: OWNER, stageId: first.id, bookedElsewhere: away, at: AT }))).toBe(
      'StageBookedOnAkoste',
    );
    // Null says it no longer is.
    expect(trip.changeStage({ by: OWNER, stageId: second.id, bookedElsewhere: null, at: AT }).isSuccess()).toBe(true);
    expect(trip.toSnapshot().stages[1].bookedElsewhere).toBeNull();
  });

  it('marks the stage of a cancelled booking and keeps it and its visits; moves it with its booking, widening the trip', () => {
    const trip = planned();
    trip.takeBooking({ booking, at: AT });
    trip.addVisits({ by: OWNER, visits: [{ title: 'Towers', day: '2027-07-11' }], at: AT });
    trip.pullDomainEvents();

    expect(trip.bookingMoved({ bookingId: 'b-1', checkIn: '2027-07-08', at: AT })).toBe(true);
    expect(trip.toSnapshot()).toMatchObject({
      from: '2027-07-08',
      stages: [{ checkIn: '2027-07-08', checkOut: '2027-07-11' }, {}],
    });
    expect(trip.bookingMoved({ bookingId: 'b-1', checkIn: '2027-07-08', checkOut: '2027-07-11', at: AT })).toBe(false);

    expect(trip.bookingCancelled({ bookingId: 'b-1', at: AT })).toBe(true);
    expect(trip.bookingCancelled({ bookingId: 'b-1', at: AT })).toBe(false);
    expect(trip.toSnapshot().stages[0]).toMatchObject({ bookingId: 'b-1', bookingCancelled: true });
    expect(trip.toSnapshot().visits).toHaveLength(1);
    expect(names(trip)).toEqual(['StageDatesFollowedEvent', 'StageBookingCancelledEvent']);
  });
});

describe('Trip: visits', () => {
  it('adds visits in one go, sorted by day and time, all or none', () => {
    const trip = planned();
    const added = trip.addVisits({
      by: OWNER,
      visits: [
        {
          title: 'Lighthouse',
          day: '2027-07-14',
          time: '10:00',
          duration: 90,
          place: { name: 'Phare des Baleines', lat: 46.24, lng: -1.56 },
        },
        { title: 'Old port', day: '2027-07-11', note: 'At sunset', url: 'https://example.org/port' },
      ],
      at: AT,
    });
    expect(added.data).toHaveLength(2);
    expect(trip.toSnapshot().visits.map(v => v.title)).toEqual(['Old port', 'Lighthouse']);
    expect(names(trip)).toEqual(['VisitsAddedEvent']);

    expect(
      refusal(
        trip.addVisits({
          by: OWNER,
          visits: [
            { title: 'Ok', day: '2027-07-12' },
            { title: 'Late', day: '2027-07-20' },
          ],
          at: AT,
        }),
      ),
    ).toBe('VisitOutsideTrip');
    expect(trip.toSnapshot().visits).toHaveLength(2);
  });

  it.each([
    [{ title: '' }, 'title'],
    [{ day: '2027-02-30' }, 'day'],
    [{ time: '25:00' }, 'time'],
    [{ duration: 0 }, 'duration'],
    [{ note: 'x'.repeat(2001) }, 'note'],
    [{ url: 'javascript:alert(1)' }, 'link'],
    [{ kind: 'party' }, 'kind'],
    [{ reservation: 'maybe' }, 'reservation'],
    [{ reservation: 'booked', reservationRef: 'x'.repeat(121) }, 'reservation reference'],
  ])('refuses a visit with %j (its %s), InvalidVisit', (change: object, _field: string) => {
    const trip = planned();
    const result = trip.addVisits({ by: OWNER, visits: [{ title: 'Visit', day: '2027-07-11', ...change }], at: AT });
    expect(refusal(result)).toBe('InvalidVisit');
  });

  it('keeps what kind of visit it is, other when none is given, and changes it', () => {
    const trip = planned();
    const [lunch, walk] = trip.addVisits({
      by: OWNER,
      visits: [
        { title: 'Lunch', day: '2027-07-11', kind: 'meal' },
        { title: 'Somewhere', day: '2027-07-12' },
      ],
      at: AT,
    }).data!;
    const kindOf = (id: string) => trip.toSnapshot().visits.find(v => v.id === id)!.kind;
    expect([kindOf(lunch), kindOf(walk)]).toEqual(['meal', 'other']);
    expect(
      trip.changeVisit({ by: OWNER, visitId: walk, changes: { kind: 'walk' }, at: AT, offsetSeconds: 0 }).isSuccess(),
    ).toBe(true);
    expect(kindOf(walk)).toBe('walk');
    expect(
      refusal(trip.changeVisit({ by: OWNER, visitId: walk, changes: { kind: 'rave' }, at: AT, offsetSeconds: 0 })),
    ).toBe('InvalidVisit');
  });

  it('says whether a visit needs booking, nothing when it is not said, and keeps a reference only once it is booked', () => {
    const trip = planned();
    const [dinner, walk] = trip.addVisits({
      by: OWNER,
      visits: [
        { title: 'Dinner', day: '2027-07-11', kind: 'meal', reservation: 'needed', reservationRef: 'ignored' },
        { title: 'Walk', day: '2027-07-12' },
      ],
      at: AT,
    }).data!;
    const of = (id: string) => {
      const visit = trip.toSnapshot().visits.find(v => v.id === id)!;
      return [visit.reservation, visit.reservationRef];
    };
    expect([of(dinner), of(walk)]).toEqual([
      ['needed', null],
      ['none', null],
    ]);
    trip.pullDomainEvents();
    const booked = trip.changeVisit({
      by: OWNER,
      visitId: dinner,
      changes: { reservation: 'booked', reservationRef: ' TABLE-42 ' },
      at: AT,
      offsetSeconds: 0,
    });
    expect(booked.isSuccess()).toBe(true);
    expect(of(dinner)).toEqual(['booked', 'TABLE-42']);
    expect(names(trip)).toEqual(['VisitChangedEvent']);
    // Changing something else keeps it booked; no longer booked, it keeps no reference.
    trip.changeVisit({ by: OWNER, visitId: dinner, changes: { time: '20:00' }, at: AT, offsetSeconds: 0 });
    expect(of(dinner)).toEqual(['booked', 'TABLE-42']);
    trip.changeVisit({ by: OWNER, visitId: dinner, changes: { reservation: 'needed' }, at: AT, offsetSeconds: 0 });
    expect(of(dinner)).toEqual(['needed', null]);
  });

  it('holds 300 visits at most, TooManyVisits', () => {
    const trip = planned();
    const many = Array.from({ length: 300 }, (_, i) => ({ title: `Visit ${i}`, day: '2027-07-11' }));
    expect(trip.addVisits({ by: OWNER, visits: many, at: AT }).isSuccess()).toBe(true);
    expect(refusal(trip.addVisits({ by: OWNER, visits: [{ title: 'One more', day: '2027-07-11' }], at: AT }))).toBe(
      'TooManyVisits',
    );
  });

  it('changes and removes a visit, and refuses a trip shortened past it', () => {
    const trip = planned();
    const [id] = trip.addVisits({ by: OWNER, visits: [{ title: 'Port', day: '2027-07-15' }], at: AT }).data!;
    expect(
      trip
        .changeVisit({ by: OWNER, visitId: id, changes: { time: '09:30', note: null }, at: AT, offsetSeconds: 0 })
        .isSuccess(),
    ).toBe(true);
    expect(refusal(trip.change({ by: OWNER, to: '2027-07-14', at: AT }))).toBe('StageOutsideTrip');
    expect(trip.removeVisit({ by: OWNER, visitId: id, at: AT }).isSuccess()).toBe(true);
    expect(trip.change({ by: OWNER, name: 'Atlantic', at: AT }).isSuccess()).toBe(true);
  });

  it('moves a visit only to a moment still to come at the place, VisitInThePast; a change that does not move it is kept', () => {
    const trip = planned();
    const [museum] = trip.addVisits({
      by: OWNER,
      visits: [{ title: 'Museum', day: '2027-07-11', time: '09:00' }],
      at: AT,
    }).data!;
    // 14:16 UTC on 12 July: 15:16 at a place an hour ahead of UTC.
    const now = new Date('2027-07-12T14:16:00Z');
    const move = (changes: object, offsetSeconds = 3600) =>
      trip.changeVisit({ by: OWNER, visitId: museum, changes, at: now, offsetSeconds });
    for (const changes of [
      { day: '2027-07-11', time: '18:00' },
      { day: '2027-07-12', time: '10:50' },
      { day: '2027-07-12', time: '15:00' },
    ]) {
      expect(refusal(move(changes))).toBe('VisitInThePast');
    }
    // 15:00 is still to come where the hour is UTC's.
    expect(move({ day: '2027-07-12', time: '15:00' }, 0).isSuccess()).toBe(true);
    expect(move({ day: '2027-07-12', time: '15:30' }).isSuccess()).toBe(true);
    // Today with no hour, or a day to come, at any hour.
    expect(move({ day: '2027-07-12', time: null }).isSuccess()).toBe(true);
    expect(move({ day: '2027-07-13', time: '07:00' }).isSuccess()).toBe(true);
    // A visit gone by is still changed where it stands: its note, done or not.
    const [gone] = trip.addVisits({
      by: OWNER,
      visits: [{ title: 'Gone', day: '2027-07-11', time: '09:00' }],
      at: AT,
    }).data!;
    expect(
      trip
        .changeVisit({ by: OWNER, visitId: gone, changes: { note: 'Great' }, at: now, offsetSeconds: 3600 })
        .isSuccess(),
    ).toBe(true);
  });

  it('moves a visit kept with when it can be done within it, VisitOutsideItsHours; one written by hand anywhere in the trip (the storm fresh-proposals)', () => {
    const trip = planned();
    const window = [
      { day: '2027-07-11', opens: '14:00', closes: '18:00' },
      { day: '2027-07-12', opens: '10:00', closes: '12:00' },
      { day: '2027-07-13', opens: '22:00', closes: '02:00' },
      { day: '2027-07-14', opens: '21:00', closes: null },
    ];
    const [fair, port] = trip.addVisits({
      by: OWNER,
      visits: [
        { title: 'Fair', day: '2027-07-11', time: '15:00', window },
        { title: 'Port', day: '2027-07-11' },
      ],
      at: AT,
    }).data!;
    const move = (visitId: string, changes: object) =>
      trip.changeVisit({ by: OWNER, visitId, changes, at: AT, offsetSeconds: 0 });
    // Within its days and their hours: past midnight, at its start when it has no end, or with no time said.
    for (const changes of [
      { day: '2027-07-12', time: '11:30' },
      { day: '2027-07-13', time: '01:00' },
      { day: '2027-07-14', time: '21:00' },
      { day: '2027-07-11', time: null },
    ]) {
      expect(move(fair, changes).isSuccess()).toBe(true);
    }
    for (const changes of [
      { day: '2027-07-10', time: '15:00' },
      { day: '2027-07-12', time: '13:00' },
      { day: '2027-07-13', time: '12:00' },
      { day: '2027-07-14', time: '22:00' },
    ]) {
      expect(refusal(move(fair, changes))).toBe('VisitOutsideItsHours');
    }
    // When it can be done is kept as its source gave it: a change does not widen it.
    expect(refusal(move(fair, { day: '2027-07-10', window: [{ day: '2027-07-10', opens: null, closes: null }] }))).toBe(
      'VisitOutsideItsHours',
    );
    expect(trip.toSnapshot().visits.find(v => v.id === fair)!.window).toEqual(window);
    // A visit written by hand goes to any day of the trip, at any time.
    expect(move(port, { day: '2027-07-14', time: '07:00' }).isSuccess()).toBe(true);
    expect(trip.toSnapshot().visits.find(v => v.id === port)!.window).toBeNull();
    // Kept outside of it, or with a window no source gives, it is refused.
    expect(
      refusal(
        trip.addVisits({ by: OWNER, visits: [{ title: 'Late', day: '2027-07-12', time: '13:00', window }], at: AT }),
      ),
    ).toBe('VisitOutsideItsHours');
    expect(
      refusal(
        trip.addVisits({
          by: OWNER,
          visits: [{ title: 'Odd', day: '2027-07-12', window: [window[1], window[0]] }],
          at: AT,
        }),
      ),
    ).toBe('InvalidVisit');
  });
});

describe('Trip: visits proposed (ADR 189)', () => {
  const stageOf = (trip: Trip, n = 0) => trip.toSnapshot().stages[n].id;

  it('keeps proposals named for the assistant, and a kept one becomes a visit on the day chosen', () => {
    const trip = planned();
    const stageId = stageOf(trip);
    const ids = trip.suggestVisits({
      by: OWNER,
      assistant: 'ChatGPT',
      suggestions: [
        {
          stageId,
          title: 'Francofolies',
          kind: 'activity',
          day: '2027-07-11',
          reason: 'The festival is on that night',
        },
        { stageId, title: 'Aquarium', reason: 'A must on a rainy day' },
      ],
      at: AT,
    }).data!;
    expect(names(trip)).toEqual(['VisitsSuggestedEvent']);
    const waiting = trip.toSnapshot().suggestions;
    expect(waiting.map(s => [s.title, s.day, s.assistant, s.suggestedBy])).toEqual([
      ['Francofolies', '2027-07-11', 'ChatGPT', OWNER],
      ['Aquarium', null, 'ChatGPT', OWNER],
    ]);

    // A friend keeps the festival on its own day, and the aquarium needs a day chosen.
    expect(trip.keepSuggestion({ by: FRIEND, suggestionId: ids[0], at: AT }).isFailure()).toBe(true);
    trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: next(), at: AT });
    trip.pullDomainEvents();
    expect(trip.keepSuggestion({ by: FRIEND, suggestionId: ids[0], at: AT }).isSuccess()).toBe(true);
    expect(names(trip)).toEqual(['SuggestionKeptEvent', 'VisitsAddedEvent']);
    expect(refusal(trip.keepSuggestion({ by: FRIEND, suggestionId: ids[1], at: AT }))).toBe('InvalidVisit');
    expect(trip.keepSuggestion({ by: FRIEND, suggestionId: ids[1], day: '2027-07-12', at: AT }).isSuccess()).toBe(true);
    const snapshot = trip.toSnapshot();
    expect(snapshot.suggestions).toEqual([]);
    expect(snapshot.visits.map(v => [v.title, v.day, v.addedBy])).toEqual([
      ['Francofolies', '2027-07-11', FRIEND],
      ['Aquarium', '2027-07-12', FRIEND],
    ]);
  });

  it("passes a proposal, and drops a stage's proposals with it", () => {
    const trip = planned();
    const [first, second] = [stageOf(trip), stageOf(trip, 1)];
    const [id] = trip.suggestVisits({
      by: OWNER,
      assistant: null,
      suggestions: [
        { stageId: first, title: 'Old port', reason: 'At sunset' },
        { stageId: second, title: 'Lighthouse', reason: 'The view' },
      ],
      at: AT,
    }).data!;
    trip.pullDomainEvents();
    expect(trip.passSuggestion({ by: OWNER, suggestionId: id, at: AT }).isSuccess()).toBe(true);
    expect(names(trip)).toEqual(['SuggestionPassedEvent']);
    expect(trip.toSnapshot().suggestions.map(s => [s.title, s.assistant])).toEqual([['Lighthouse', null]]);
    expect(trip.removeStage({ by: OWNER, stageId: second, at: AT }).isSuccess()).toBe(true);
    expect(trip.toSnapshot().suggestions).toEqual([]);
  });

  it("passes a stage's event or place for the member who passes it only, once, and forgets it with the stage (the storm fresh-proposals)", () => {
    const trip = planned();
    trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: next(), at: AT });
    const [first, second] = [stageOf(trip), stageOf(trip, 1)];
    trip.pullDomainEvents();
    expect(trip.passProposal({ by: OWNER, stageId: first, proposalId: 'e-1', at: AT }).data).toBe('e-1');
    expect(names(trip)).toEqual(['ProposalPassedEvent']);
    expect(trip.passProposal({ by: OWNER, stageId: first, proposalId: 'e-1', at: AT }).isSuccess()).toBe(true);
    expect(names(trip)).toEqual([]);
    trip.passProposal({ by: FRIEND, stageId: second, proposalId: 'e-1', at: AT });
    expect(
      trip.toSnapshot().passed!.map(p => [p.accountId, p.stageId === first ? 'first' : 'second', p.proposalId]),
    ).toEqual([
      [OWNER, 'first', 'e-1'],
      [FRIEND, 'second', 'e-1'],
    ]);
    expect(trip.removeStage({ by: OWNER, stageId: second, at: AT }).isSuccess()).toBe(true);
    expect(trip.toSnapshot().passed!.map(p => p.accountId)).toEqual([OWNER]);
  });

  it('refuses a pass from outside the trip, NotATripMember; on a stage it has not, not found; of an id no source gives, InvalidProposal', () => {
    const trip = planned();
    const stageId = stageOf(trip);
    expect(refusal(trip.passProposal({ by: 'stranger', stageId, proposalId: 'e-1', at: AT }))).toBe('NotATripMember');
    expect(trip.passProposal({ by: OWNER, stageId: 'no-stage', proposalId: 'e-1', at: AT }).isFailure()).toBe(true);
    expect(refusal(trip.passProposal({ by: OWNER, stageId, proposalId: 'a b', at: AT }))).toBe('InvalidProposal');
    expect(refusal(trip.passProposal({ by: OWNER, stageId, proposalId: 'x'.repeat(201), at: AT }))).toBe(
      'InvalidProposal',
    );
    expect(trip.toSnapshot().passed).toEqual([]);
  });

  it('refuses a proposal with no reason, InvalidSuggestion; a day outside its stage, SuggestionOutsideStage; past 60, TooManySuggestions', () => {
    const trip = planned();
    const stageId = stageOf(trip);
    expect(refusal(trip.suggestVisits({ by: OWNER, assistant: null, suggestions: [], at: AT }))).toBe(
      'InvalidSuggestion',
    );
    expect(
      refusal(
        trip.suggestVisits({ by: OWNER, assistant: null, suggestions: [{ stageId, title: 'X', reason: ' ' }], at: AT }),
      ),
    ).toBe('InvalidSuggestion');
    expect(
      refusal(
        trip.suggestVisits({
          by: OWNER,
          assistant: null,
          suggestions: [{ stageId, title: 'X', day: '2027-07-14', reason: 'Why not' }],
          at: AT,
        }),
      ),
    ).toBe('SuggestionOutsideStage');
    expect(
      refusal(
        trip.suggestVisits({
          by: FRIEND,
          assistant: null,
          suggestions: [{ stageId, title: 'X', reason: 'R' }],
          at: AT,
        }),
      ),
    ).toBe('NotATripMember');
    const many = Array.from({ length: 60 }, (_, i) => ({ stageId, title: `Place ${i}`, reason: 'R' }));
    expect(trip.suggestVisits({ by: OWNER, assistant: null, suggestions: many, at: AT }).isSuccess()).toBe(true);
    expect(
      refusal(
        trip.suggestVisits({
          by: OWNER,
          assistant: null,
          suggestions: [{ stageId, title: 'One', reason: 'R' }],
          at: AT,
        }),
      ),
    ).toBe('TooManySuggestions');
  });
});

describe('Trip: its calendar', () => {
  it('renders stages over their nights and visits at their time or over their day, escaped and folded', () => {
    const trip = planned();
    trip.addVisits({
      by: OWNER,
      visits: [
        {
          title: 'Lighthouse, at last; climb',
          day: '2027-07-14',
          time: '23:30',
          duration: 60,
          place: { name: 'Phare', lat: 46.24, lng: -1.56 },
        },
        { title: 'Market', day: '2027-07-11', note: 'Bring a bag\nand cash', url: 'https://example.org/market' },
        { title: 'Boat', day: '2027-07-12', reservation: 'booked', reservationRef: 'B-9' },
      ],
      at: AT,
    });
    const stageId = trip.toSnapshot().stages[1].id;
    trip.changeStage({ by: OWNER, stageId, bookedElsewhere: { name: 'Camping', address: '1 rue du Phare' }, at: AT });
    const s = trip.toSnapshot();
    const ics = renderTripCalendar({ id: s.id, name: s.name, stages: s.stages, visits: s.visits }, AT);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270710\r\nDTEND;VALUE=DATE:20270713\r\nSUMMARY:La Rochelle\r\n');
    expect(ics).toContain('GEO:46.16;-1.15');
    expect(ics).toContain('DTSTART:20270714T233000\r\nDTEND:20270715T003000\r\nSUMMARY:Lighthouse\\, at last\\; climb');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270711\r\nDTEND;VALUE=DATE:20270712');
    expect(ics).toContain('DESCRIPTION:Bring a bag\\nand cash\\nhttps://example.org/market');
    expect(ics).toContain('DESCRIPTION:Booked: B-9');
    expect(ics).toContain('LOCATION:1 rue du Phare\r\nDESCRIPTION:Booked elsewhere\\nCamping\\n1 rue du Phare');
    expect(ics.split('\r\n').every(line => Buffer.byteLength(line) <= 75)).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});

describe('Trip: a visit marked done', () => {
  const withVisit = () => {
    const trip = planned();
    const [id] = trip.addVisits({ by: OWNER, visits: [{ title: 'Aquarium', day: '2027-07-11' }], at: AT }).data!;
    trip.pullDomainEvents();
    return { trip, id };
  };
  const doneOf = (trip: Trip, id: string) => trip.toSnapshot().visits.find(v => v.id === id)!.done ?? false;

  it('is not done when added, marked done by a member and not done again, each recording VisitMarkedDone', () => {
    const { trip, id } = withVisit();
    expect(doneOf(trip, id)).toBe(false);
    expect(trip.markVisitDone({ by: OWNER, visitId: id, done: true, at: AT }).data).toBe(id);
    expect(doneOf(trip, id)).toBe(true);
    const [marked] = trip.pullDomainEvents();
    expect(marked.name).toBe('VisitMarkedDoneEvent');
    expect(marked.payload).toEqual({ tripId: trip.id, by: OWNER, at: AT.toISOString(), visitId: id, done: true });
    expect(trip.markVisitDone({ by: OWNER, visitId: id, done: false, at: AT }).isSuccess()).toBe(true);
    expect(doneOf(trip, id)).toBe(false);
    expect(names(trip)).toEqual(['VisitMarkedDoneEvent']);
  });

  it('marked as it already is, changes nothing and records nothing', () => {
    const { trip, id } = withVisit();
    expect(trip.markVisitDone({ by: OWNER, visitId: id, done: false, at: AT }).isSuccess()).toBe(true);
    expect(names(trip)).toEqual([]);
    trip.markVisitDone({ by: OWNER, visitId: id, done: true, at: AT });
    trip.pullDomainEvents();
    expect(trip.markVisitDone({ by: OWNER, visitId: id, done: true, at: AT }).isSuccess()).toBe(true);
    expect(names(trip)).toEqual([]);
    expect(doneOf(trip, id)).toBe(true);
  });

  it('stays done when the visit changes, and reads not done from a snapshot saved before visits could be marked', () => {
    const { trip, id } = withVisit();
    trip.markVisitDone({ by: OWNER, visitId: id, done: true, at: AT });
    trip.changeVisit({ by: OWNER, visitId: id, changes: { time: '10:00' }, at: AT, offsetSeconds: 0 });
    expect(doneOf(trip, id)).toBe(true);
    const snapshot = trip.toSnapshot();
    const old = Trip.fromSnapshot({ ...snapshot, visits: snapshot.visits.map(({ done: _, ...v }) => v) });
    expect(old.markVisitDone({ by: OWNER, visitId: id, done: false, at: AT }).isSuccess()).toBe(true);
    expect(names(old)).toEqual([]);
  });

  it('refuses a caller who is not a member, NotATripMember, and an unknown visit, NotFound', () => {
    const { trip, id } = withVisit();
    expect(refusal(trip.markVisitDone({ by: FRIEND, visitId: id, done: true, at: AT }))).toBe('NotATripMember');
    expect(refusal(trip.markVisitDone({ by: OWNER, visitId: 'nope', done: true, at: AT }))).toBe('NotFound');
    expect(names(trip)).toEqual([]);
    expect(doneOf(trip, id)).toBe(false);
  });
});

describe('Trip: a member reminded of a visit (the storm visit-reminders)', () => {
  const withVisit = () => {
    const trip = planned();
    trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: next(), at: AT });
    const [id] = trip.addVisits({
      by: OWNER,
      visits: [{ title: 'Aquarium', day: '2027-07-11', time: '10:00' }],
      at: AT,
    }).data!;
    trip.pullDomainEvents();
    return { trip, id };
  };
  const remindersOf = (trip: Trip, accountId: string) =>
    trip.toSnapshot().members.find(m => m.accountId === accountId)!.reminders ?? {};

  it('keeps a member’s own reminder, changes it, takes it away, each recording VisitReminderSet', () => {
    const { trip, id } = withVisit();
    expect(trip.remindVisit({ by: FRIEND, visitId: id, minutes: 30, at: AT }).data).toBe(30);
    expect(remindersOf(trip, FRIEND)).toEqual({ [id]: 30 });
    expect(remindersOf(trip, OWNER)).toEqual({});
    const [set] = trip.pullDomainEvents();
    expect(set.name).toBe('VisitReminderSetEvent');
    expect(set.payload).toEqual({ tripId: trip.id, by: FRIEND, at: AT.toISOString(), visitId: id, minutes: 30 });
    trip.remindVisit({ by: FRIEND, visitId: id, minutes: 60, at: AT });
    expect(remindersOf(trip, FRIEND)).toEqual({ [id]: 60 });
    trip.remindVisit({ by: FRIEND, visitId: id, minutes: null, at: AT });
    expect(remindersOf(trip, FRIEND)).toEqual({});
    expect(names(trip)).toEqual(['VisitReminderSetEvent', 'VisitReminderSetEvent']);
  });

  it('set as it already is, changes nothing and records nothing', () => {
    const { trip, id } = withVisit();
    expect(trip.remindVisit({ by: OWNER, visitId: id, minutes: null, at: AT }).isSuccess()).toBe(true);
    trip.remindVisit({ by: OWNER, visitId: id, minutes: 15, at: AT });
    trip.pullDomainEvents();
    expect(trip.remindVisit({ by: OWNER, visitId: id, minutes: 15, at: AT }).data).toBe(15);
    expect(names(trip)).toEqual([]);
  });

  it('refuses another delay InvalidReminder, a visit the trip has not, and anyone not a member', () => {
    const { trip, id } = withVisit();
    expect(refusal(trip.remindVisit({ by: OWNER, visitId: id, minutes: 45, at: AT }))).toBe('InvalidReminder');
    expect(trip.remindVisit({ by: OWNER, visitId: 'nope', minutes: 30, at: AT }).isFailure()).toBe(true);
    expect(refusal(trip.remindVisit({ by: 'stranger', visitId: id, minutes: 30, at: AT }))).toBe('NotATripMember');
    expect(names(trip)).toEqual([]);
  });

  it('is an alarm in the member’s calendar that many minutes before the visit’s time, and none for a visit of the whole day', () => {
    const { trip, id } = withVisit();
    const s = trip.toSnapshot();
    const calendar = (reminders: Record<string, number>) =>
      renderTripCalendar({ id: s.id, name: s.name, stages: s.stages, visits: s.visits, reminders }, AT);
    expect(calendar({ [id]: 15 })).toContain(
      'BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Aquarium\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\nEND:VEVENT',
    );
    expect(calendar({})).not.toContain('VALARM');
    const allDay = { ...s, visits: s.visits.map(v => ({ ...v, time: null })) };
    expect(renderTripCalendar({ ...allDay, reminders: { [id]: 15 } }, AT)).not.toContain('VALARM');
  });

  it('keeps it as the visit moves, and lets it go with the visit removed', () => {
    const { trip, id } = withVisit();
    trip.remindVisit({ by: OWNER, visitId: id, minutes: 30, at: AT });
    trip.changeVisit({ by: OWNER, visitId: id, changes: { time: '15:00' }, at: AT, offsetSeconds: 0 });
    expect(remindersOf(trip, OWNER)).toEqual({ [id]: 30 });
    trip.removeVisit({ by: FRIEND, visitId: id, at: AT });
    expect(remindersOf(trip, OWNER)).toEqual({});
  });
});

describe('Trip: a reminder told on the member’s devices when it falls due (the storm visit-reminder-push)', () => {
  // The Aquarium is on 11 July 2027 at 10:00 in Paris: 08:00 UTC, summer time.
  const PARIS = 'Europe/Paris';
  const reminded = (minutes = 30) => {
    const trip = planned();
    trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: next(), at: AT });
    const [id] = trip.addVisits({
      by: OWNER,
      visits: [
        { title: 'Aquarium', day: '2027-07-11', time: '10:00', place: { name: 'Nîmes', lat: 43.83, lng: 4.36 } },
      ],
      at: AT,
    }).data!;
    trip.remindVisit({ by: FRIEND, visitId: id, minutes, at: AT });
    trip.pullDomainEvents();
    return { trip, id };
  };
  const utc = (iso: string) => new Date(iso);

  it('is told once its delay before the visit’s hour has begun, on the visit’s clocks, and only once', () => {
    const { trip, id } = reminded(30);
    expect(trip.nextReminderDay).toBe('2027-07-11');
    expect(trip.dueReminders({ at: utc('2027-07-11T07:29:00Z'), zones: { [id]: PARIS } })).toBe(0);
    expect(names(trip)).toEqual([]);
    expect(trip.dueReminders({ at: utc('2027-07-11T07:30:00Z'), zones: { [id]: PARIS } })).toBe(1);
    const [due] = trip.pullDomainEvents();
    expect(due.name).toBe('VisitReminderDueEvent');
    expect(due.payload).toEqual({
      id: expect.any(String),
      tripId: trip.id,
      accountId: FRIEND,
      visitId: id,
      title: 'Aquarium',
      place: 'Nîmes',
      day: '2027-07-11',
      time: '10:00',
      minutes: 30,
      at: '2027-07-11T07:30:00.000Z',
    });
    expect(trip.nextReminderDay).toBeNull();
    expect(trip.dueReminders({ at: utc('2027-07-11T07:45:00Z'), zones: { [id]: PARIS } })).toBe(0);
    expect(names(trip)).toEqual([]);
  });

  it('reads the hour in the zone the server located, and in Akoste’s when none was', () => {
    const { trip, id } = reminded(15);
    // 10:00 in New York is 14:00 UTC: at 09:45 Paris time, nothing is due there yet.
    expect(trip.dueReminders({ at: utc('2027-07-11T07:45:00Z'), zones: { [id]: 'America/New_York' } })).toBe(0);
    expect(trip.dueReminders({ at: utc('2027-07-11T07:45:00Z'), zones: {} })).toBe(1);
    expect(names(trip)).toEqual(['VisitReminderDueEvent']);
  });

  it('rings again once its visit moves or its delay changes, and not for a visit that has begun', () => {
    const { trip, id } = reminded(30);
    trip.dueReminders({ at: utc('2027-07-11T07:30:00Z'), zones: { [id]: PARIS } });
    trip.changeVisit({ by: OWNER, visitId: id, changes: { time: '15:00' }, at: AT, offsetSeconds: 0 });
    expect(trip.nextReminderDay).toBe('2027-07-11');
    trip.pullDomainEvents();
    // Its new hour has already begun by the time the sweep reads it: settled, without a fact.
    expect(trip.dueReminders({ at: utc('2027-07-11T13:05:00Z'), zones: { [id]: PARIS } })).toBe(1);
    expect(names(trip)).toEqual([]);
    expect(trip.nextReminderDay).toBeNull();
    trip.remindVisit({ by: FRIEND, visitId: id, minutes: 60, at: AT });
    expect(trip.nextReminderDay).toBe('2027-07-11');
  });

  it('says where a visit is to read its zone: its place, or the stage slept at, and nothing for a visit at no time', () => {
    const { trip, id } = reminded(30);
    expect(trip.reminderPlaces()).toEqual([{ visitId: id, lat: 43.83, lng: 4.36 }]);
    trip.changeVisit({ by: OWNER, visitId: id, changes: { time: null }, at: AT, offsetSeconds: 0 });
    expect(trip.reminderPlaces()).toEqual([]);
    expect(trip.nextReminderDay).toBeNull();
  });
});

describe('Trip: each member’s review, and its public link (the storm trip-review)', () => {
  const EVE = new Date('2027-07-14T23:00:00Z');
  const LAST_DAY = new Date('2027-07-15T08:00:00Z');
  const LATER = new Date('2027-08-01T08:00:00Z');
  const withFriend = () => {
    const trip = planned();
    trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: next(), at: AT });
    trip.pullDomainEvents();
    return trip;
  };
  const reviewOf = (trip: Trip, accountId: string) =>
    trip.toSnapshot().members.find(m => m.accountId === accountId)?.review ?? null;

  it('refuses a review before the trip’s last day TripNotOverYet, and keeps one from that day on, recorded', () => {
    const trip = withFriend();
    expect(refusal(trip.review({ by: FRIEND, rating: 4, comment: null, at: EVE }))).toBe('TripNotOverYet');
    expect(reviewOf(trip, FRIEND)).toBeNull();

    const kept = trip.review({ by: FRIEND, rating: 4, comment: '  Superbe côte  ', at: LAST_DAY });
    expect(kept.data).toEqual({ rating: 4, comment: 'Superbe côte', at: LAST_DAY.toISOString() });
    expect(reviewOf(trip, FRIEND)).toEqual({ rating: 4, comment: 'Superbe côte', at: LAST_DAY.toISOString() });
    expect(names(trip)).toEqual(['TripReviewedEvent']);
  });

  it('replaces a member’s review when they say it again, recorded again; an empty comment is none', () => {
    const trip = withFriend();
    trip.review({ by: FRIEND, rating: 4, comment: 'Bien', at: LAST_DAY });
    trip.review({ by: OWNER, rating: 5, comment: null, at: LAST_DAY });
    trip.review({ by: FRIEND, rating: 2, comment: '   ', at: LATER });
    expect(reviewOf(trip, FRIEND)).toEqual({ rating: 2, comment: null, at: LATER.toISOString() });
    expect(reviewOf(trip, OWNER)).toMatchObject({ rating: 5 });
    expect(names(trip)).toEqual(['TripReviewedEvent', 'TripReviewedEvent', 'TripReviewedEvent']);
  });

  it('refuses a rating that is not 1 to 5 whole stars InvalidTripRating, a comment past 2000 characters TripCommentTooLong', () => {
    const trip = withFriend();
    for (const rating of [0, 6, 3.5, Number.NaN]) {
      expect(refusal(trip.review({ by: FRIEND, rating, comment: null, at: LAST_DAY }))).toBe('InvalidTripRating');
    }
    expect(refusal(trip.review({ by: FRIEND, rating: 3, comment: 'x'.repeat(2001), at: LAST_DAY }))).toBe(
      'TripCommentTooLong',
    );
    expect(trip.review({ by: FRIEND, rating: 3, comment: `  ${'x'.repeat(2000)}  `, at: LAST_DAY }).isSuccess()).toBe(
      true,
    );
  });

  it('refuses a review, a share and an unshare by anyone but a member NotATripMember', () => {
    const trip = withFriend();
    expect(refusal(trip.review({ by: 'stranger', rating: 5, comment: null, at: LAST_DAY }))).toBe('NotATripMember');
    expect(refusal(trip.shareByLink({ by: 'stranger', key: 'k', at: LAST_DAY }))).toBe('NotATripMember');
    expect(refusal(trip.unshareLink({ by: 'stranger', at: LAST_DAY }))).toBe('NotATripMember');
  });

  it('forgets the review of a member who leaves, or is removed', () => {
    const trip = withFriend();
    trip.review({ by: FRIEND, rating: 4, comment: 'Bien', at: LAST_DAY });
    trip.leave({ by: FRIEND, at: LAST_DAY });
    trip.join({ accountId: FRIEND, invitation: 'invite-1', calendarSecret: next(), at: LAST_DAY });
    expect(reviewOf(trip, FRIEND)).toBeNull();
    trip.review({ by: FRIEND, rating: 4, comment: 'Bien', at: LAST_DAY });
    trip.removeMember({ by: OWNER, accountId: FRIEND, at: LAST_DAY });
    expect(trip.toSnapshot().members.map(m => m.accountId)).toEqual([OWNER]);
  });

  it('is shared from its last day on, once: sharing again keeps its key and records nothing; unsharing drops it', () => {
    const trip = withFriend();
    expect(refusal(trip.shareByLink({ by: FRIEND, key: 'key-1', at: EVE }))).toBe('TripNotOverYet');
    expect(trip.shareByLink({ by: FRIEND, key: 'key-1', at: LAST_DAY }).data).toBe('key-1');
    expect(trip.shareByLink({ by: OWNER, key: 'key-2', at: LATER }).data).toBe('key-1');
    expect(trip.toSnapshot().shareKey).toBe('key-1');
    expect(names(trip)).toEqual(['TripSharedEvent']);

    expect(trip.unshareLink({ by: OWNER, at: LATER }).isSuccess()).toBe(true);
    expect(trip.unshareLink({ by: FRIEND, at: LATER }).isSuccess()).toBe(true);
    expect(trip.toSnapshot().shareKey).toBeNull();
    expect(names(trip)).toEqual(['TripUnsharedEvent']);

    expect(trip.shareByLink({ by: FRIEND, key: 'key-3', at: LATER }).data).toBe('key-3');
  });

  it('rebuilds a trip saved before it could be shared as not shared', () => {
    const before = planned().toSnapshot();
    delete before.shareKey;
    expect(Trip.fromSnapshot(before).toSnapshot().shareKey).toBeNull();
  });
});
