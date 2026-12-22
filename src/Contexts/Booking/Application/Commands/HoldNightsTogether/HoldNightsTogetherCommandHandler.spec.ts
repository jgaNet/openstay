import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { Id } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { HoldNightsCommandEvent } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandEvent';
import { HoldNightsCommandHandler } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandHandler';
import { ReleaseHoldCommandEvent } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandEvent';
import { ReleaseHoldCommandHandler } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandHandler';
import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';
import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { PostgresHolds } from '@Contexts/Booking/Infrastructure/PostgresHolds';
import { PostgresListingCalendars } from '@Contexts/Booking/Infrastructure/PostgresListingCalendars';

import { HoldNightsTogetherCommandEvent } from './HoldNightsTogetherCommandEvent';
import { HoldNightsTogetherCommandHandler } from './HoldNightsTogetherCommandHandler';

/**
 * Several listings held as one stay (the group-holds storm): all or none, the first refusal by its own name, one stay towards the
 * three a traveller holds, one end for every hold of it, and released together, but for a hold a booking used.
 */
const now = new Date('2027-03-01T10:00:00Z');
const clock = () => now;
const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const terms = (id: string, overrides: Partial<ListingTerms> = {}): ListingTerms => ({
  id,
  hostId: 'host-1',
  organisationId: null,
  title: 'A room',
  description: '',
  language: 'en',
  defaultLanguage: 'en',
  city: 'Lisbon',
  country: 'PT',
  capacity: 2,
  nightlyPrice: 10000,
  free: false,
  freeMaxNights: null,
  freeCardRequired: false,
  venue: null,
  cleaningFee: 0,
  currency: 'EUR',
  cancellationPolicy: 'flexible',
  status: 'published',
  minNights: 1,
  maxNights: 30,
  touristTax: 0,
  bookingMode: 'instant',
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  settings: [],
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: { checkInDays: days, checkOutDays: days },
  verified: false,
  verifiedAt: null,
  photos: [],
  location: null,
  ...overrides,
});
const rooms = Array.from({ length: 12 }, (_, index) => terms(`room-${index + 1}`));
const single = terms('single-room', { capacity: 1 });
const example = terms('example-room', { hostId: 'demo-host' });
const testRoom = terms('test-room', { hostId: 'test-host' });
const all = new Map([...rooms, single, example, testRoom].map(listing => [listing.id, listing]));
const listings = {
  findById: async (id: string) => all.get(id) ?? null,
  settingNames: async () => [],
  timeZoneOf: async () => null,
  findPublished: async () => [],
  arrivalOf: async () => null,
  findByHost: async () => [],
} as IListingTerms;
const travellers: ITravellers = { isTraveller: async () => true };
const suspended = { isSuspended: async () => false } as unknown as ISuspendedHosts;
/** The host of `example-room` is a demo account: its listing is an example, held by nobody. */
const demoHosts = { isDemo: async (hostId: string) => hostId === 'demo-host' } as unknown as IDemoHosts;
/** The test accounts (ADR 212): a test host and a test traveller. */
const testers = {
  testersAmong: async (ids: string[]) => new Set(ids.filter(id => id === 'test-host' || id === 'tester-1')),
} as unknown as ITesters;

let database: PostgresDatabase;
let holds: PostgresHolds;
let calendars: PostgresListingCalendars;

beforeEach(async () => {
  database = await openEphemeralDatabase();
  holds = new PostgresHolds(database);
  calendars = new PostgresListingCalendars(database);
  await database.migrate();
});
afterEach(() => database.close());

/** The caller's context: with no unit of work, the events go to the bus once the use case has succeeded, and are kept here. */
const context = (subjectId = 'traveller-1') => {
  const published: { name: string; payload: unknown }[] = [];
  const ctx = {
    traceId: 'group-holds',
    auth: subjectId ? { subjectId, role: 'USER' } : {},
    afterCommit: (callback: () => void) => callback(),
    eventBus: { publish: (event: { name: string; payload: unknown }) => published.push(event) },
  } as unknown as ExecutionContext;
  return { ctx, published };
};

const together = () =>
  new HoldNightsTogetherCommandHandler(
    listings,
    travellers,
    calendars,
    holds,
    900,
    suspended,
    demoHosts,
    clock,
    testers,
  );
const holdTogether = (listingIds: string[], guests = 2, checkIn = '2027-03-02', checkOut = '2027-03-05') =>
  together().execute(
    HoldNightsTogetherCommandEvent.set({
      checkIn,
      checkOut,
      stays: listingIds.map(listingId => ({ listingId, guests })),
    }),
    context().ctx,
  );
const holdOne = (listingId: string, checkIn = '2027-04-02', checkOut = '2027-04-05', by = 'traveller-1') =>
  new HoldNightsCommandHandler(
    listings,
    travellers,
    calendars,
    holds,
    900,
    suspended,
    demoHosts,
    clock,
    testers,
  ).execute(HoldNightsCommandEvent.set({ listingId, checkIn, checkOut, guests: 1 }), context(by).ctx);
const release = (holdId: string) =>
  new ReleaseHoldCommandHandler(holds, calendars, clock).execute(
    ReleaseHoldCommandEvent.set({ holdId }),
    context().ctx,
  );
const ids = (count: number) => rooms.slice(0, count).map(room => room.id);
const nights = ['2027-03-02', '2027-03-03', '2027-03-04'];

describe('HoldNightsTogether', () => {
  it('holds ten rooms in one decision: one group, one end, a hold for each in the order of the stays', async () => {
    const result = await holdTogether(ids(10));
    expect(result.isSuccess()).toBe(true);
    const { groupId, holdIds } = result.data as { groupId: string; holdIds: string[] };
    expect(holdIds).toHaveLength(10);

    const placed = await Promise.all(holdIds.map(id => holds.findById(id)));
    expect(placed.map(hold => hold?.listingId)).toEqual(ids(10));
    expect(new Set(placed.map(hold => hold?.groupId))).toEqual(new Set([groupId]));
    expect(new Set(placed.map(hold => hold?.expiresAt.toISOString()))).toEqual(new Set(['2027-03-01T10:15:00.000Z']));
    for (const room of ids(10)) {
      expect((await calendars.findByListing(room))?.givesEveryNight(nights, now)).toBe(false);
    }
  });

  it('holds all or none: the first refusal, by its own name, refuses the group, and nothing is held', async () => {
    const refused = await holdTogether(['room-1', 'single-room', 'room-2']);
    expect(refused.error?.type).toBe('TooManyGuests');
    expect(await holds.findRunningByTraveller('traveller-1', now)).toEqual([]);
    expect(await calendars.findByListing('room-1')).toBeNull();

    // A night of the third room is taken: its refusal is the group's, and the first two rooms stay free.
    await holdOne('room-3', '2027-03-04', '2027-03-06');
    const taken = await holdTogether(['room-1', 'room-2', 'room-3']);
    expect(taken.error?.type).toBe('NightNotBookable');
    expect((await holds.findRunningByTraveller('traveller-1', now)).map(hold => hold.listingId)).toEqual(['room-3']);
    expect(await calendars.findByListing('room-1')).toBeNull();

    const unknown = await holdTogether(['room-1', 'nowhere']);
    expect(unknown.error?.type).toBe('NotFound');
  });

  it('refuses a listing of a demo host, alone or in a group, as an example, and holds nothing', async () => {
    expect((await holdOne('example-room')).error?.type).toBe('ExampleListing');
    expect((await holdTogether(['room-1', 'example-room'])).error?.type).toBe('ExampleListing');
    expect(await holds.findRunningByTraveller('traveller-1', now)).toEqual([]);
    expect(await calendars.findByListing('room-1')).toBeNull();
  });

  it('keeps a test listing to test accounts, and a test account to test listings (ADR 212)', async () => {
    // A test host's listing does not exist for anyone else; a real host's is not a test account's to hold.
    expect((await holdOne('test-room')).error?.type).toBe('NotFound');
    expect((await holdTogether(['room-1', 'test-room'])).error?.type).toBe('NotFound');
    expect((await holdOne('room-1', '2027-04-02', '2027-04-05', 'tester-1')).error?.type).toBe('NotATestListing');
    expect(await holds.findRunningByTraveller('traveller-1', now)).toEqual([]);
    // Between test accounts, a hold is a hold.
    expect((await holdOne('test-room', '2027-04-02', '2027-04-05', 'tester-1')).isSuccess()).toBe(true);
  });

  it('refuses a listing named twice, and a group of no listing or of more than ten', async () => {
    expect((await holdTogether(['room-1', 'room-2', 'room-1'])).error?.type).toBe('HoldGroupRepeatsListing');
    expect((await holdTogether([])).error?.type).toBe('HoldGroupSizeOutOfRange');
    expect((await holdTogether(ids(11))).error?.type).toBe('HoldGroupSizeOutOfRange');
    expect(await holds.findRunningByTraveller('traveller-1', now)).toEqual([]);
  });

  it('counts a group as one stay: a group of ten and two holds are three, and a fourth stay is refused', async () => {
    expect((await holdTogether(ids(10))).isSuccess()).toBe(true);
    expect((await holdOne('room-11', '2027-04-02', '2027-04-05')).isSuccess()).toBe(true);
    expect((await holdOne('room-12', '2027-05-02', '2027-05-05')).isSuccess()).toBe(true);
    expect(await holds.countRunningStaysByTraveller('traveller-1', now)).toBe(3);

    expect((await holdOne('single-room', '2027-06-02', '2027-06-05')).error?.type).toBe('TooManyHolds');
    expect((await holdTogether(['room-1', 'room-2'], 2, '2027-07-02', '2027-07-05')).error?.type).toBe('TooManyHolds');
  });

  it('refuses a caller nobody signed in', async () => {
    const result = await together().execute(
      HoldNightsTogetherCommandEvent.set({ checkIn: '2027-03-02', checkOut: '2027-03-05', stays: [] }),
      context('').ctx,
    );
    expect(result.isFailure()).toBe(true);
  });
});

describe('ReleaseHold of a hold of a group', () => {
  it('releases every running hold of the group, each recording HoldReleased, and keeps the one a booking used', async () => {
    const { holdIds } = (await holdTogether(ids(3))).data as { holdIds: string[] };
    const used = (await holds.findById(holdIds[0]))!;
    expect(used.use(new Id('booking-1'), now).isSuccess()).toBe(true);
    expect((await holds.save(used)).isSuccess()).toBe(true);

    const { ctx, published } = context();
    const released = await new ReleaseHoldCommandHandler(holds, calendars, clock).execute(
      ReleaseHoldCommandEvent.set({ holdId: holdIds[1] }),
      ctx,
    );
    expect(released.isSuccess()).toBe(true);
    const recorded = published
      .filter(event => event.name === 'HoldReleasedEvent')
      .map(event => (event.payload as { holdId: string }).holdId)
      .sort();
    expect(recorded).toEqual([holdIds[1], holdIds[2]].sort());

    const statuses = await Promise.all(holdIds.map(async id => (await holds.findById(id))!.toSnapshot().status));
    expect(statuses).toEqual(['used', 'released', 'released']);
    expect((await calendars.findByListing('room-2'))?.givesEveryNight(nights, now)).toBe(true);
    expect((await calendars.findByListing('room-3'))?.givesEveryNight(nights, now)).toBe(true);
    expect(await holds.countRunningStaysByTraveller('traveller-1', now)).toBe(0);
  });

  it('releases a hold on its own alone, as today', async () => {
    const group = (await holdTogether(ids(2))).data as { holdIds: string[] };
    const alone = (await holdOne('room-5')).data as { id: string };
    expect((await release(alone.id)).isSuccess()).toBe(true);
    expect((await holds.findRunningByTraveller('traveller-1', now)).map(hold => hold.id).sort()).toEqual(
      [...group.holdIds].sort(),
    );
  });
});
