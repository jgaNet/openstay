import { ListingHistoryAudience, ListingHistoryFact, MOST_LISTING_HISTORY_ENTRIES } from './ListingHistory';
import { ListingHistoryNotYours } from './ListingExceptions';

function fact(overrides: Partial<ListingHistoryFact>): ListingHistoryFact {
  return {
    at: '2026-06-01T10:00:00.000Z',
    about: 'listing',
    fact: 'ListingDescribed',
    by: { role: 'host', id: 'host-1' },
    bookingId: null,
    travellerId: null,
    details: {},
    ...overrides,
  };
}

const facts: ListingHistoryFact[] = [
  fact({ at: null, fact: 'ListingDrafted' }),
  fact({ at: '2026-05-01T10:00:00.000Z', fact: 'ListingPublished' }),
  fact({
    at: '2026-06-02T10:00:00.000Z',
    about: 'booking',
    fact: 'BookingRequested',
    by: { role: 'traveller', id: 'ana' },
    bookingId: 'b-ana',
    travellerId: 'ana',
  }),
  fact({
    at: '2026-06-03T10:00:00.000Z',
    about: 'booking',
    fact: 'BookingRequested',
    by: { role: 'traveller', id: 'bob' },
    bookingId: 'b-bob',
    travellerId: 'bob',
  }),
  fact({ at: '2026-06-04T10:00:00.000Z', fact: 'ListingSuspendedByModeration', by: { role: 'akoste', id: null } }),
  fact({
    at: '2026-06-05T10:00:00.000Z',
    fact: 'ListingReinstated',
    by: { role: 'administrator', id: 'admin-1' },
    details: { note: 'Checked again' },
  }),
  fact({
    at: '2026-06-06T10:00:00.000Z',
    about: 'report',
    fact: 'ListingReported',
    by: { role: 'account', id: 'someone' },
    details: { reason: 'scam' },
  }),
  fact({
    at: '2026-07-01T10:00:00.000Z',
    about: 'review',
    fact: 'StayReviewed',
    by: { role: 'traveller', id: 'ana' },
    bookingId: 'b-ana',
    travellerId: 'ana',
    details: { rating: 4, removed: true },
  }),
  fact({ at: '2026-08-01T10:00:00.000Z', fact: 'ListingArchived' }),
];

const stays = [
  { travellerId: 'ana', madeAt: '2026-06-02T10:00:00.000Z', checkOut: '2026-06-20' },
  { travellerId: 'bob', madeAt: '2026-06-03T10:00:00.000Z', checkOut: '2026-06-04' },
];

describe('ListingHistoryAudience: who reads what of a listing’s history (ADR 167)', () => {
  it('reads the caller as an administrator first, then its host side, then a traveller, and refuses anyone else', () => {
    expect(ListingHistoryAudience.readerOf({ isAdministrator: true, isHostSide: true, hasStayed: true }).data).toBe(
      'administrator',
    );
    expect(ListingHistoryAudience.readerOf({ isAdministrator: false, isHostSide: true, hasStayed: true }).data).toBe(
      'host',
    );
    expect(ListingHistoryAudience.readerOf({ isAdministrator: false, isHostSide: false, hasStayed: true }).data).toBe(
      'traveller',
    );
    const refused = ListingHistoryAudience.readerOf({ isAdministrator: false, isHostSide: false, hasStayed: false });
    expect(refused.isFailure() && refused.error).toBeInstanceOf(ListingHistoryNotYours);
  });

  it('tells an administrator everything, newest first and the undated last, every author named', () => {
    const told = ListingHistoryAudience.tell('administrator', 'admin-1', facts, stays);
    expect(told.map(each => each.fact)).toEqual([
      'ListingArchived',
      'StayReviewed',
      'ListingReported',
      'ListingReinstated',
      'ListingSuspendedByModeration',
      'BookingRequested',
      'BookingRequested',
      'ListingPublished',
      'ListingDrafted',
    ]);
    expect(told.find(each => each.fact === 'ListingReinstated')).toMatchObject({
      by: { role: 'administrator', id: 'admin-1' },
      details: { note: 'Checked again' },
    });
  });

  it('tells the host side everything but the reports and the removed reviews, and Akoste’s decisions without their author', () => {
    const told = ListingHistoryAudience.tell('host', 'host-1', facts, stays);
    expect(told.map(each => each.fact)).not.toContain('ListingReported');
    expect(told.map(each => each.fact)).not.toContain('StayReviewed');
    expect(told.find(each => each.fact === 'ListingReinstated')).toMatchObject({
      by: { role: 'akoste', id: null },
      details: {},
    });
    expect(told.filter(each => each.about === 'booking')).toHaveLength(2);
  });

  it('tells a traveller their own stays and what befell the listing while they held a stay to come, nothing else', () => {
    const told = ListingHistoryAudience.tell('traveller', 'ana', facts, stays);
    expect(told.map(each => [each.fact, each.bookingId])).toEqual([
      ['ListingReinstated', null],
      ['ListingSuspendedByModeration', null],
      ['BookingRequested', 'b-ana'],
    ]);

    const bob = ListingHistoryAudience.tell('traveller', 'bob', facts, stays);
    expect(bob.map(each => each.fact)).toEqual(['BookingRequested']);
  });

  it('tells the latest entries only', () => {
    const many = Array.from({ length: MOST_LISTING_HISTORY_ENTRIES + 20 }, (_, n) =>
      fact({ at: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString() }),
    );
    const told = ListingHistoryAudience.tell('host', 'host-1', many, []);
    expect(told).toHaveLength(MOST_LISTING_HISTORY_ENTRIES);
    expect(told[0].at).toBe(many[many.length - 1].at);
  });
});
