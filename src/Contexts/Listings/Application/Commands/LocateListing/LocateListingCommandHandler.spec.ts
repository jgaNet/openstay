import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { Role } from '@SharedKernel/Domain';

import { IAddressGeocoder, GeocodedAddress } from '@Contexts/Listings/Application/Ports/IAddressGeocoder';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';

import { LocateListingCommandEvent } from './LocateListingCommandEvent';
import { LocateListingCommandHandler } from './LocateListingCommandHandler';

const NOW = new Date('2026-12-22T10:00:00.000Z');

function draft(): Listing {
  const listing = Listing.create({
    hostId: new Id('host-1'),
    description: ListingDescription.create({
      title: 'A flat',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    }).data as ListingDescription,
  });
  listing.pullDomainEvents();
  return listing;
}

/** A geocoder that says whether a transaction was open when it was asked. */
class Geocoder implements IAddressGeocoder {
  asked: { address: string; inTransaction: boolean }[] = [];
  constructor(private readonly unitOfWork: InMemoryUnitOfWork) {}
  async locate(address: string): Promise<IResult<GeocodedAddress>> {
    this.asked.push({ address, inTransaction: this.unitOfWork.hasActiveTransaction() });
    return Result.ok({ latitude: 38.72, longitude: -9.14, city: 'Lisbon', postalCode: '1100-001' });
  }
}

function setup(listing: Listing | null) {
  const unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox());
  const geocoder = new Geocoder(unitOfWork);
  const handler = new LocateListingCommandHandler(
    { findById: async () => listing, save: async () => Result.ok() } as never,
    { permissionIn: async () => null } as never,
    geocoder,
    { zoneAt: async () => 'Europe/Lisbon' },
  );
  const run = (payload: Record<string, unknown>, by = 'host-1') => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: by, role: Role.USER },
      eventBus: bus,
      unitOfWork,
    });
    return handler.handle(
      bus.publish(LocateListingCommandEvent.set({ listingId: 'listing-1', ...payload } as never), context),
    );
  };
  return { geocoder, run };
}

describe('LocateListingCommandHandler, asking the geocoder (ADR 205)', () => {
  it('asks the geocoder before the transaction opens, never inside it, and places the listing where it answered', async () => {
    const listing = draft();
    const { geocoder, run } = setup(listing);

    const operation = await run({ address: '1 Rua Augusta' });

    expect(operation.status).toBe('SUCCESS');
    expect(geocoder.asked).toEqual([{ address: '1 Rua Augusta', inTransaction: false }]);
    expect(listing.location?.value).toMatchObject({ latitude: 38.72, longitude: -9.14 });
  });

  it('asks nothing for a point given, nor for a listing that does not exist', async () => {
    const given = setup(draft());
    expect((await given.run({ latitude: 38.7, longitude: -9.1 })).status).toBe('SUCCESS');
    expect(given.geocoder.asked).toEqual([]);

    const missing = setup(null);
    expect((await missing.run({ address: '1 Rua Augusta' })).status).toBe('ERROR');
    expect(missing.geocoder.asked).toEqual([]);
  });
});
