import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';
import { Role } from '@SharedKernel/Domain';

import {
  BlockNightsCommandEvent,
  BlockNightsCommandHandler,
  UnblockNightsCommandEvent,
  UnblockNightsCommandHandler,
} from '@Contexts/Booking/Application/Commands';
import { IListingTerms, ListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';
import { SqliteListingCalendarRepository } from '@Contexts/Booking/Infrastructure/SqliteListingCalendarRepository';

describe('BlockNightsCommandHandler and UnblockNightsCommandHandler', () => {
  let database: SqliteDataSource;
  let calendars: SqliteListingCalendarRepository;
  const terms: IListingTerms = {
    publishedIn: async () => [],
    of: async id => (id === 'listing' ? ({ id, hostId: 'host-1', status: 'draft' } as ListingTerms) : null),
  };

  const contextOf = (subjectId: string) => {
    const eventBus = new InMemoryEventBus({ eventEmitter: new EventEmitter() });
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId, role: Role.USER },
      eventBus,
      unitOfWork: new SqliteUnitOfWork(database),
    });
    return { eventBus, context };
  };
  const block = (subjectId: string, listingId: string, from: string, to: string) => {
    const { eventBus, context } = contextOf(subjectId);
    return new BlockNightsCommandHandler(calendars, terms).handle(
      eventBus.publish(BlockNightsCommandEvent.set({ listingId, from, to }), context),
    );
  };
  const unblock = (subjectId: string, from: string, to: string) => {
    const { eventBus, context } = contextOf(subjectId);
    return new UnblockNightsCommandHandler(calendars, terms).handle(
      eventBus.publish(UnblockNightsCommandEvent.set({ listingId: 'listing', from, to }), context),
    );
  };

  beforeEach(() => {
    database = SqliteDataSource.open(':memory:');
    calendars = new SqliteListingCalendarRepository(database);
  });
  afterEach(() => database.close());

  it('blocks and frees the host’s nights, keeping one calendar per listing', async () => {
    expect((await block('host-1', 'listing', '2026-05-01', '2026-05-04')).result?.isSuccess()).toBe(true);
    expect((await unblock('host-1', '2026-05-02', '2026-05-03')).result?.isSuccess()).toBe(true);
    const calendar = await calendars.findByListing('listing');
    expect(calendar?.blocked).toEqual(['2026-05-01', '2026-05-03']);
    expect(calendar?.version).toBe(2);
  });

  it('refuses anyone but the host, and a listing that does not exist, storing nothing', async () => {
    expect((await block('host-2', 'listing', '2026-05-01', '2026-05-04')).result?.error?.type).toBe(
      'NotTheListingHost',
    );
    expect((await block('host-1', 'missing', '2026-05-01', '2026-05-04')).result?.isFailure()).toBe(true);
    expect(await calendars.findByListing('listing')).toBeNull();
  });
});
