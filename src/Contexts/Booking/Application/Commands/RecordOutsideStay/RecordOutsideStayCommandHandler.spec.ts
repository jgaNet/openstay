import { jest } from '@jest/globals';

import { EventBus } from '@Architecture/Application/EventBus';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';

import { CancelOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/CancelOutsideStay/CancelOutsideStayCommandEvent';
import { CancelOutsideStayCommandHandler } from '@Contexts/Booking/Application/Commands/CancelOutsideStay/CancelOutsideStayCommandHandler';
import { CompleteOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/CompleteOutsideStay/CompleteOutsideStayCommandEvent';
import { CompleteOutsideStayCommandHandler } from '@Contexts/Booking/Application/Commands/CompleteOutsideStay/CompleteOutsideStayCommandHandler';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { PostgresListingCalendars } from '@Contexts/Booking/Infrastructure/PostgresListingCalendars';
import { PostgresOutsideStays } from '@Contexts/Booking/Infrastructure/PostgresOutsideStays';

import { RecordOutsideStayCommandEvent } from './RecordOutsideStayCommandEvent';
import { RecordOutsideStayCommandHandler } from './RecordOutsideStayCommandHandler';

const at = new Date('2027-03-01T12:00:00Z');
const listing = { id: 'listing-1', hostId: 'host-1', organisationId: null } as unknown as ListingTerms;
const listings = { findById: async (id: string) => (id === listing.id ? listing : null) } as unknown as IListingTerms;
const collaborators: ICollaborators = { permissionIn: async () => null };
const eventBus = { connect: jest.fn(), publish: jest.fn(), subscribe: jest.fn() } as unknown as EventBus;

let database: PostgresDatabase;
let calendars: PostgresListingCalendars;
let stays: PostgresOutsideStays;
let outbox: InMemoryOutbox;

beforeEach(async () => {
  database = await openEphemeralDatabase();
  calendars = new PostgresListingCalendars(database);
  stays = new PostgresOutsideStays(database);
  await database.migrate();
  outbox = new InMemoryOutbox();
});

afterEach(async () => {
  await database.close();
});

const context = (subjectId: string) =>
  new ExecutionContext({
    traceId: 'trace',
    eventBus,
    unitOfWork: new InMemoryUnitOfWork([outbox.store], outbox),
    auth: { subjectId, role: 'USER' },
  });

const record = (body: Record<string, unknown>, by = 'host-1') =>
  new RecordOutsideStayCommandHandler(listings, calendars, stays, collaborators, () => at).execute(
    RecordOutsideStayCommandEvent.set({ listingId: listing.id, from: '2027-04-01', to: '2027-04-04', ...body }),
    context(by),
  );

describe('Recording, completing and cancelling a stay taken elsewhere (the outside-stays storm)', () => {
  it('records a stay by hand and takes its nights in the listing’s calendar, both stored', async () => {
    const recorded = await record({ channel: 'phone', guestName: 'Ada', guests: 2 });
    expect(recorded.isSuccess()).toBe(true);
    const { id } = recorded.data as { id: string };

    expect((await stays.findById(id))!.toView()).toMatchObject({
      source: 'recorded',
      channel: 'phone',
      guestName: 'Ada',
    });
    expect((await calendars.findByListing(listing.id))!.givesEveryNight(['2027-04-02'], at)).toBe(false);
  });

  it('refuses by name nights already taken, a value not allowed and a caller who is not the host, and stores nothing', async () => {
    await record({});

    expect((await record({ from: '2027-04-03', to: '2027-04-05' })).error?.type).toBe('NightsNotAvailable');
    expect((await record({ from: '2027-05-01', to: '2027-05-02', guests: 0 })).error?.type).toBe(
      'InvalidOutsideGuests',
    );
    expect((await record({ from: '2027-05-01', to: '2027-05-02' }, 'someone')).error?.type).toBe('NotTheStayHost');
    expect(await stays.ofListing(listing.id)).toHaveLength(1);
    expect((await calendars.findByListing(listing.id))!.givesEveryNight(['2027-05-01', '2027-04-04'], at)).toBe(true);
  });

  it('completes a stay without changing a night, and cancels one recorded by hand, which frees its nights', async () => {
    const { id } = (await record({})).data as { id: string };

    const completed = await new CompleteOutsideStayCommandHandler(stays, listings, collaborators).execute(
      CompleteOutsideStayCommandEvent.set({ id, amount: 30000, currency: 'EUR' }),
      context('host-1'),
    );
    expect(completed.isSuccess()).toBe(true);
    expect((await stays.findById(id))!.toView()).toMatchObject({
      amount: 30000,
      currency: 'EUR',
      checkIn: '2027-04-01',
    });
    expect((await calendars.findByListing(listing.id))!.givesEveryNight(['2027-04-01'], at)).toBe(false);

    const cancel = new CancelOutsideStayCommandHandler(stays, calendars, listings, collaborators);
    expect((await cancel.execute(CancelOutsideStayCommandEvent.set({ id }), context('someone'))).error?.type).toBe(
      'NotTheStayHost',
    );
    expect((await cancel.execute(CancelOutsideStayCommandEvent.set({ id }), context('host-1'))).isSuccess()).toBe(true);
    expect((await stays.findById(id))!.status).toBe('cancelled');
    expect((await calendars.findByListing(listing.id))!.givesEveryNight(['2027-04-01', '2027-04-03'], at)).toBe(true);
    expect(
      (await cancel.execute(CancelOutsideStayCommandEvent.set({ id: 'none' }), context('host-1'))).error?.type,
    ).toBe('NotFound');
  });
});
