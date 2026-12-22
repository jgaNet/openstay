import { Journey } from './Journey';

/**
 * A person's journey to book a place (ADR 195, storm book-accommodation-journey): started with any constraints or none, at revision 1;
 * each change of them raises the revision; abandoned on its owner's word, after which it is neither changed nor abandoned again; to any
 * other account it is not there.
 */
const AT = new Date('2027-06-01T10:00:00.000Z');
const LATER = new Date('2027-06-02T09:30:00.000Z');
const OWNER = 'owner-1';
const STRANGER = 'stranger-1';

const names = (journey: Journey) => journey.pullDomainEvents().map(event => event.name);
const typeOf = (result: { error?: unknown }) => (result.error as { type?: string } | undefined)?.type;

const started = () => {
  const journey = Journey.startBooking({
    ownerId: OWNER,
    constraints: { place: { label: 'Biarritz' }, party: { adults: 2 } },
    at: AT,
  }).data as Journey;
  journey.pullDomainEvents();
  return journey;
};

describe('Journey: starting', () => {
  it('starts a journey to book a place, open, at revision 1, its own id, and records JourneyStarted', () => {
    const result = Journey.startBooking({ ownerId: OWNER, constraints: { place: { label: 'Biarritz' } }, at: AT });
    const journey = result.data as Journey;
    expect(journey.toSnapshot()).toEqual({
      id: journey.id,
      version: 0,
      kind: 'BookAccommodation',
      ownerId: OWNER,
      revision: 1,
      status: 'open',
      constraints: {
        place: { label: 'Biarritz', latitude: null, longitude: null },
        dates: null,
        party: null,
        budget: null,
      },
      listingId: null,
      quote: null,
      startedAt: AT.toISOString(),
      changedAt: AT.toISOString(),
    });
    expect(journey.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      [
        'JourneyStartedEvent',
        { journeyId: journey.id, by: OWNER, at: AT.toISOString(), kind: 'BookAccommodation', revision: 1 },
      ],
    ]);
  });

  it('starts with no constraint at all', () => {
    const journey = Journey.startBooking({ ownerId: OWNER, constraints: {}, at: AT }).data as Journey;
    expect(journey.toSnapshot().constraints).toEqual({ place: null, dates: null, party: null, budget: null });
  });

  it('refuses a constraint its rule refuses, and makes no journey', () => {
    const result = Journey.startBooking({
      ownerId: OWNER,
      constraints: { dates: { checkIn: '2027-07-10', checkOut: '2027-07-01' } },
      at: AT,
    });
    expect(typeOf(result)).toBe('InvalidJourneyDates');
  });
});

describe('Journey: changing its constraints', () => {
  it('replaces, clears and keeps the parts, raises the revision, and records JourneyConstraintsChanged with it', () => {
    const journey = started();
    const changed = journey.changeConstraints({
      by: OWNER,
      changes: { dates: { checkIn: '2027-07-10', checkOut: '2027-07-13' }, party: null },
      at: LATER,
    });
    expect(changed.isSuccess()).toBe(true);
    expect(journey.toSnapshot()).toMatchObject({
      revision: 2,
      changedAt: LATER.toISOString(),
      startedAt: AT.toISOString(),
      constraints: {
        place: { label: 'Biarritz' },
        dates: { checkIn: '2027-07-10', checkOut: '2027-07-13' },
        party: null,
      },
    });
    expect(journey.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      ['JourneyConstraintsChangedEvent', { journeyId: journey.id, by: OWNER, at: LATER.toISOString(), revision: 2 }],
    ]);
  });

  it('records nothing and keeps the revision when the change changes nothing', () => {
    const journey = started();
    expect(journey.changeConstraints({ by: OWNER, changes: { party: { adults: 2 } }, at: LATER }).isSuccess()).toBe(
      true,
    );
    expect(journey.revision).toBe(1);
    expect(names(journey)).toEqual([]);
  });

  it('refuses a part its rule refuses, and changes nothing', () => {
    const journey = started();
    const refused = journey.changeConstraints({
      by: OWNER,
      changes: { budget: { amount: 0, currency: 'EUR' } },
      at: LATER,
    });
    expect(typeOf(refused)).toBe('InvalidJourneyBudget');
    expect(journey.revision).toBe(1);
    expect(names(journey)).toEqual([]);
  });

  it('answers NotFound to another account, as for a journey that is not there', () => {
    const journey = started();
    expect(typeOf(journey.changeConstraints({ by: STRANGER, changes: { party: null }, at: LATER }))).toBe('NotFound');
    expect(journey.revision).toBe(1);
  });
});

describe('Journey: abandoning', () => {
  it('abandons on its owner’s word and records JourneyAbandoned', () => {
    const journey = started();
    expect(journey.abandon({ by: OWNER, at: LATER }).isSuccess()).toBe(true);
    expect(journey.toSnapshot()).toMatchObject({ status: 'abandoned', changedAt: LATER.toISOString(), revision: 1 });
    expect(names(journey)).toEqual(['JourneyAbandonedEvent']);
  });

  it('refuses JourneyNotOpen a second abandon, and a change of an abandoned journey', () => {
    const journey = started();
    journey.abandon({ by: OWNER, at: LATER });
    journey.pullDomainEvents();
    expect(typeOf(journey.abandon({ by: OWNER, at: LATER }))).toBe('JourneyNotOpen');
    expect(typeOf(journey.changeConstraints({ by: OWNER, changes: { party: null }, at: LATER }))).toBe(
      'JourneyNotOpen',
    );
    expect(names(journey)).toEqual([]);
  });

  it('answers NotFound to another account', () => {
    const journey = started();
    expect(typeOf(journey.abandon({ by: STRANGER, at: LATER }))).toBe('NotFound');
    expect(journey.toSnapshot().status).toBe('open');
  });
});

describe('Journey: choosing its listing', () => {
  it('chooses a listing offered, keeps the revision, and records JourneyListingChosen', () => {
    const journey = started();
    expect(journey.chooseListing({ by: OWNER, listingId: 'listing-1', available: true, at: LATER }).isSuccess()).toBe(
      true,
    );
    expect(journey.toSnapshot()).toMatchObject({ listingId: 'listing-1', revision: 1, changedAt: LATER.toISOString() });
    expect(journey.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      [
        'JourneyListingChosenEvent',
        { journeyId: journey.id, by: OWNER, at: LATER.toISOString(), listingId: 'listing-1' },
      ],
    ]);
  });

  it('refuses JourneyListingNotFound a listing that is not offered, and changes nothing', () => {
    const journey = started();
    const refused = journey.chooseListing({ by: OWNER, listingId: 'gone', available: false, at: LATER });
    expect(typeOf(refused)).toBe('JourneyListingNotFound');
    expect(journey.toSnapshot().listingId).toBeNull();
    expect(names(journey)).toEqual([]);
  });

  it('records nothing for the listing already chosen, and drops the quote noted when another is chosen', () => {
    const journey = started();
    journey.chooseListing({ by: OWNER, listingId: 'listing-1', available: true, at: LATER });
    journey.noteQuote({ by: OWNER, quoteId: 'quote-1', quote: { listingId: 'listing-1' }, at: LATER });
    journey.pullDomainEvents();

    journey.chooseListing({ by: OWNER, listingId: 'listing-1', available: true, at: LATER });
    expect(names(journey)).toEqual([]);
    expect(journey.toSnapshot().quote).toEqual({ id: 'quote-1', revision: 1 });

    journey.chooseListing({ by: OWNER, listingId: 'listing-2', available: true, at: LATER });
    expect(journey.toSnapshot()).toMatchObject({ listingId: 'listing-2', quote: null });
    expect(names(journey)).toEqual(['JourneyListingChosenEvent']);
  });

  it('refuses JourneyNotOpen on an abandoned journey, and answers NotFound to another account', () => {
    const journey = started();
    expect(typeOf(journey.chooseListing({ by: STRANGER, listingId: 'listing-1', available: true, at: LATER }))).toBe(
      'NotFound',
    );
    journey.abandon({ by: OWNER, at: LATER });
    expect(typeOf(journey.chooseListing({ by: OWNER, listingId: 'listing-1', available: true, at: LATER }))).toBe(
      'JourneyNotOpen',
    );
  });
});

describe('Journey: noting its quote', () => {
  it('notes the quote at the current revision, keeps the revision, and records JourneyQuoteNoted', () => {
    const journey = started();
    journey.chooseListing({ by: OWNER, listingId: 'listing-1', available: true, at: AT });
    journey.changeConstraints({ by: OWNER, changes: { party: { adults: 3 } }, at: AT });
    journey.pullDomainEvents();

    expect(
      journey.noteQuote({ by: OWNER, quoteId: 'quote-1', quote: { listingId: 'listing-1' }, at: LATER }).isSuccess(),
    ).toBe(true);
    expect(journey.toSnapshot()).toMatchObject({ quote: { id: 'quote-1', revision: 2 }, revision: 2 });
    expect(journey.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      [
        'JourneyQuoteNotedEvent',
        { journeyId: journey.id, by: OWNER, at: LATER.toISOString(), quoteId: 'quote-1', revision: 2 },
      ],
    ]);
  });

  it('chooses the quote’s listing with it when none is chosen', () => {
    const journey = started();
    journey.noteQuote({ by: OWNER, quoteId: 'quote-1', quote: { listingId: 'listing-9' }, at: LATER });
    expect(journey.toSnapshot()).toMatchObject({ listingId: 'listing-9', quote: { id: 'quote-1', revision: 1 } });
    expect(names(journey)).toEqual(['JourneyListingChosenEvent', 'JourneyQuoteNotedEvent']);
  });

  it('records nothing for the same quote at the same revision, and notes it again at a later one', () => {
    const journey = started();
    journey.noteQuote({ by: OWNER, quoteId: 'quote-1', quote: { listingId: 'listing-1' }, at: LATER });
    journey.pullDomainEvents();
    journey.noteQuote({ by: OWNER, quoteId: 'quote-1', quote: { listingId: 'listing-1' }, at: LATER });
    expect(names(journey)).toEqual([]);
    journey.changeConstraints({ by: OWNER, changes: { party: { adults: 4 } }, at: LATER });
    journey.pullDomainEvents();
    journey.noteQuote({ by: OWNER, quoteId: 'quote-1', quote: { listingId: 'listing-1' }, at: LATER });
    expect(journey.toSnapshot().quote).toEqual({ id: 'quote-1', revision: 2 });
  });

  it('refuses JourneyQuoteNotFound a quote that is not the owner’s, and JourneyQuoteNotForListing one of another listing', () => {
    const journey = started();
    journey.chooseListing({ by: OWNER, listingId: 'listing-1', available: true, at: AT });
    journey.pullDomainEvents();
    expect(typeOf(journey.noteQuote({ by: OWNER, quoteId: 'theirs', quote: null, at: LATER }))).toBe(
      'JourneyQuoteNotFound',
    );
    expect(
      typeOf(journey.noteQuote({ by: OWNER, quoteId: 'quote-2', quote: { listingId: 'listing-2' }, at: LATER })),
    ).toBe('JourneyQuoteNotForListing');
    expect(journey.toSnapshot().quote).toBeNull();
    expect(names(journey)).toEqual([]);
  });

  it('refuses JourneyNotOpen on an abandoned journey, and answers NotFound to another account', () => {
    const journey = started();
    const quote = { listingId: 'listing-1' };
    expect(typeOf(journey.noteQuote({ by: STRANGER, quoteId: 'quote-1', quote, at: LATER }))).toBe('NotFound');
    journey.abandon({ by: OWNER, at: LATER });
    expect(typeOf(journey.noteQuote({ by: OWNER, quoteId: 'quote-1', quote, at: LATER }))).toBe('JourneyNotOpen');
  });
});

describe('Journey: storage', () => {
  it('round-trips through its snapshot, recording nothing', () => {
    const journey = started();
    journey.changeConstraints({ by: OWNER, changes: { budget: { amount: 12000, currency: 'EUR' } }, at: LATER });
    const rebuilt = Journey.fromSnapshot({ ...journey.toSnapshot(), version: 3 });
    expect(rebuilt.toSnapshot()).toEqual({ ...journey.toSnapshot(), version: 3 });
    expect(rebuilt.version).toBe(3);
    expect(names(rebuilt)).toEqual([]);
  });

  it('throws on a corrupted snapshot', () => {
    const snapshot = started().toSnapshot();
    expect(() => Journey.fromSnapshot({ ...snapshot, revision: 0 })).toThrow('Corrupted journey');
    expect(() => Journey.fromSnapshot({ ...snapshot, ownerId: '' })).toThrow('Corrupted journey');
    expect(() => Journey.fromSnapshot({ ...snapshot, quote: { id: 'quote-1', revision: 2 } })).toThrow(
      'Corrupted journey',
    );
  });
});
