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
  });
});
