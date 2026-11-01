import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';
import { Role } from '@SharedKernel/Domain';

import {
  DraftListingCommandEvent,
  DraftListingCommandHandler,
  ListingDescriptionPayload,
} from '@Contexts/Listings/Application/Commands';
import { NotAHost } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { SqliteListingRepository } from '@Contexts/Listings/Infrastructure/SqliteListingRepository';

describe('DraftListingCommandHandler', () => {
  let database: SqliteDataSource;
  let listings: SqliteListingRepository;
  let handler: DraftListingCommandHandler;
  const hosts = new Set(['host-1']);
  const description: ListingDescriptionPayload = {
    title: 'Loft by the canal',
    city: 'Amsterdam',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 2500,
    cancellationPolicy: 'strict',
  };

  const draftAs = async (subjectId: string) => {
    const eventBus = new InMemoryEventBus({ eventEmitter: new EventEmitter() });
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId, role: Role.USER },
      eventBus,
      unitOfWork: new SqliteUnitOfWork(database),
    });
    return handler.handle(eventBus.publish(DraftListingCommandEvent.set(description), context));
  };
  const pendingFacts = () => (database.database.prepare('SELECT COUNT(*) AS n FROM outbox').get() as { n: number }).n;

  beforeEach(() => {
    database = SqliteDataSource.open(':memory:');
    listings = new SqliteListingRepository(database);
    handler = new DraftListingCommandHandler(listings, { isHost: async id => hosts.has(id) });
  });
  afterEach(() => database.close());

  it('stores a draft for a host and answers its id', async () => {
    const operation = await draftAs('host-1');
    const { id } = operation.result?.data as { id: string };
    const listing = await listings.findById(id);
    expect(listing?.status).toBe('draft');
    expect(listing?.hostId.value).toBe('host-1');
    expect(listing?.version).toBe(1);
  });

  it('refuses an account that is not a host, and stores nothing', async () => {
    const operation = await draftAs('traveller-1');
    expect(operation.result?.error).toBeInstanceOf(NotAHost);
    expect(pendingFacts()).toBe(0);
  });
});
