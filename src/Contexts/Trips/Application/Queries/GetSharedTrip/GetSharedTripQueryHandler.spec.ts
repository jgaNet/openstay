import { TripSnapshot } from '@Contexts/Trips/Domain/Trip/DTOs';

import { sharedTripView } from './GetSharedTripQueryHandler';

const trip: TripSnapshot = {
  id: 'trip-1',
  version: 3,
  name: 'Atlantique',
  ownerId: 'owner-1',
  from: '2027-07-10',
  to: '2027-07-13',
  invitation: 'invitation-secret',
  shareKey: 'share-key',
  members: [
    {
      accountId: 'owner-1',
      joinedAt: '2027-06-01T00:00:00.000Z',
      calendarSecret: 'calendar-owner',
      startPlace: { name: '12 rue des Lilas, Rennes', lat: 48.1, lng: -1.6 },
      review: { rating: 5, comment: 'Superbe', at: '2027-07-13T09:00:00.000Z' },
    },
    {
      accountId: 'friend-1',
      joinedAt: '2027-06-02T00:00:00.000Z',
      calendarSecret: 'calendar-friend',
      review: { rating: 4, comment: null, at: '2027-07-13T08:00:00.000Z' },
    },
    { accountId: 'quiet-1', joinedAt: '2027-06-03T00:00:00.000Z', calendarSecret: 'calendar-quiet' },
  ],
  stages: [
    {
      id: 'stage-1',
      place: { name: 'La Rochelle', lat: 46.16, lng: -1.15 },
      checkIn: '2027-07-10',
      checkOut: '2027-07-13',
      bookingId: 'booking-1',
      bookingCancelled: false,
      bookedElsewhere: null,
      guide: 'What to taste',
      addedBy: 'owner-1',
    },
  ],
  visits: [
    {
      id: 'visit-1',
      title: 'Aquarium',
      kind: 'culture',
      day: '2027-07-11',
      time: '10:00',
      duration: 90,
      place: { name: 'Aquarium de La Rochelle', lat: 46.15, lng: -1.15 },
      note: 'Door code 1234',
      url: null,
      reservation: 'booked',
      reservationRef: 'REF-42',
      done: true,
      addedBy: 'friend-1',
    },
  ],
  suggestions: [],
  deleted: false,
  createdAt: '2027-06-01T00:00:00.000Z',
};

describe('GetSharedTrip: a trip as its public link shows it (the storm trip-review)', () => {
  it('shows its days, its places, its visits, how many travelled and its reviews by their authors’ names, and their average', () => {
    expect(sharedTripView(trip, new Map([['owner-1', 'Ana B.']]))).toEqual({
      name: 'Atlantique',
      from: '2027-07-10',
      to: '2027-07-13',
      stages: [{ place: 'La Rochelle', checkIn: '2027-07-10', checkOut: '2027-07-13', nights: 3 }],
      visits: [
        {
          day: '2027-07-11',
          time: '10:00',
          title: 'Aquarium',
          kind: 'culture',
          place: 'Aquarium de La Rochelle',
          done: true,
        },
      ],
      members: 3,
      reviews: [
        { rating: 4, comment: null, at: '2027-07-13T08:00:00.000Z', author: null },
        { rating: 5, comment: 'Superbe', at: '2027-07-13T09:00:00.000Z', author: 'Ana B.' },
      ],
      rating: { average: 4.5, count: 2 },
    });
  });

  it('shows nothing private: no account, no booking, no reference, no note, no calendar, no invitation, no key', () => {
    const shown = JSON.stringify(sharedTripView(trip, new Map()));
    for (const secret of [
      'owner-1',
      'friend-1',
      'booking-1',
      'REF-42',
      'Door code',
      'calendar-',
      'invitation-secret',
      'share-key',
      'rue des Lilas',
      'trip-1',
      'stage-1',
      'visit-1',
    ]) {
      expect(shown).not.toContain(secret);
    }
  });

  it('has no average before anyone reviewed it', () => {
    const quiet = { ...trip, members: trip.members.map(({ review: _, ...m }) => m) };
    expect(sharedTripView(quiet, new Map()).rating).toEqual({ average: null, count: 0 });
  });
});
