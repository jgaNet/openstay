import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Booking, BookingRequest } from '@Contexts/Booking/Domain/Booking/Booking';

const range = (from: string, to: string): NightRange => {
  const stay = NightRange.from({ from, to });
  if (stay.isFailure()) throw stay.error;
  return stay.data;
};

const lines = [
  { label: 'Nights', for: 'host', amount: 20000 },
  { label: 'Cleaning fee', for: 'host', amount: 2500 },
];

const requestOf = (overrides: Partial<BookingRequest> = {}): BookingRequest => ({
  quoteId: 'quote-1',
  listingId: 'listing-1',
  hostId: 'host-1',
  travellerId: 'traveller-1',
  stay: range('2030-06-01', '2030-06-03'),
  guests: 2,
  lines,
  nightlyPrices: [],
  cancellationPolicy: 'moderate',
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  quoteValidUntil: new Date('2030-05-01T10:30:00Z'),
  listingPublished: true,
  at: new Date('2030-05-01T10:00:00Z'),
  ...overrides,
});

describe('Booking conditions versions', () => {
  it('a booking made at once has one version of its own, brought in by its traveller when it was made', () => {
    const booked = Booking.confirm(requestOf());
    if (booked.isFailure()) throw booked.error;

    const [first] = booked.data.toSnapshot().conditions;
    expect(booked.data.toSnapshot().conditions).toHaveLength(1);
    expect(first).toEqual({
      since: '2030-05-01T10:00:00.000Z',
      by: 'traveller-1',
      checkIn: '2030-06-01',
      checkOut: '2030-06-03',
      guests: 2,
      lines,
      cancellationPolicy: 'moderate',
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
    });
  });

  it('a request made in request mode has the same one version, brought in by its traveller', () => {
    const asked = Booking.request({ ...requestOf(), ttlSeconds: 3600 });
    if (asked.isFailure()) throw asked.error;

    expect(asked.data.toSnapshot().conditions.map(version => version.by)).toEqual(['traveller-1']);
  });

  it('a change of dates adds a version, brought in by its traveller, and never changes the one before it', () => {
    const booked = Booking.confirm(requestOf());
    if (booked.isFailure()) throw booked.error;
    const before = booked.data.toSnapshot().conditions[0];

    const changed = booked.data.changeDates(
      {
        stay: range('2030-07-01', '2030-07-05'),
        lines: [{ label: 'Nights', for: 'host', amount: 40000 }],
        nightlyPrices: [],
      },
      new Date('2030-05-02T09:00:00Z'),
    );
    expect(changed.isFailure()).toBe(false);

    const versions = booked.data.toSnapshot().conditions;
    expect(versions).toHaveLength(2);
    expect(versions[0]).toEqual(before);
    expect(versions[1]).toMatchObject({
      since: '2030-05-02T09:00:00.000Z',
      by: 'traveller-1',
      checkIn: '2030-07-01',
      checkOut: '2030-07-05',
      guests: 2,
      lines: [{ label: 'Nights', for: 'host', amount: 40000 }],
      cancellationPolicy: 'moderate',
    });
  });

  it('keeps every version through a snapshot, and hands out copies of them', () => {
    const booked = Booking.confirm(requestOf());
    if (booked.isFailure()) throw booked.error;
    booked.data.changeDates(
      { stay: range('2030-07-01', '2030-07-05'), lines, nightlyPrices: [] },
      new Date('2030-05-02T09:00:00Z'),
    );

    const copy = Booking.fromSnapshot(booked.data.toSnapshot());
    expect(copy.toSnapshot().conditions).toEqual(booked.data.toSnapshot().conditions);

    const exposed = booked.data.conditions;
    exposed[0].lines[0].amount = 1;
    expect(booked.data.conditions[0].lines[0].amount).toBe(20000);
  });
});
