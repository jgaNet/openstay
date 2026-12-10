import { ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { RoomTypePriceSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { ListingFacts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { NightlyPrices } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPrices';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';

import { RoomTypePriceSetIntegrationEventHandler } from './RoomTypePriceSetIntegrationEventHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const facts = (overrides: Partial<ListingFacts> = {}): ListingFacts => ({
  hostId: 'owner-1',
  nightlyPrice: 9000,
  free: false,
  currency: 'EUR',
  archived: false,
  managesOrganisation: false,
  visibleToCaller: true,
  ...overrides,
});

class Prices implements Partial<IListingPricesRepository> {
  readonly kept = new Map<string, ListingPrices>();
  async findByListing(listingId: string): Promise<ListingPrices | null> {
    const kept = this.kept.get(listingId);
    return kept ? ListingPrices.fromSnapshot(kept.toSnapshot()) : null;
  }
  async save(prices: ListingPrices): Promise<IResult<undefined>> {
    this.kept.set(prices.listingId, ListingPrices.fromSnapshot(prices.toSnapshot()));
    return Result.ok(undefined);
  }
}

function context() {
  const published: { name: string }[] = [];
  const ctx = {
    afterCommit: (callback: () => void) => callback(),
    eventBus: { publish: (event: { name: string }) => published.push(event) },
  } as unknown as ExecutionContext;
  return { ctx, published };
}

const priced = RoomTypePriceSetIntegrationEvent.set({
  roomTypeId: 'type-1',
  unitIds: ['unit-1', 'unit-2', 'archived', 'yen', 'gone'],
  nightlyPrice: 11000,
  currency: 'EUR',
  at: NOW.toISOString(),
});

describe('RoomTypePriceSetIntegrationEventHandler (Hotels → Pricing)', () => {
  it('prices every night of each unit from today at the type’s price, as its host would, once however often it is told', async () => {
    const prices = new Prices();
    const byListing: Record<string, ListingFacts> = {
      'unit-1': facts(),
      'unit-2': facts(),
      archived: facts({ archived: true }),
      yen: facts({ currency: 'JPY' }),
    };
    const handler = new RoomTypePriceSetIntegrationEventHandler(
      prices as unknown as IListingPricesRepository,
      { findListing: async id => byListing[id] ?? null },
      () => NOW,
    );

    const first = context();
    expect((await handler.execute(priced, first.ctx)).isSuccess()).toBe(true);
    expect(first.published.map(each => each.name)).toEqual(['NightlyPricesSetEvent', 'NightlyPricesSetEvent']);
    expect([...prices.kept.keys()]).toEqual(['unit-1', 'unit-2']);
    const nights = (prices.kept.get('unit-1') as ListingPrices).seasonalPrices.nights;
    expect(nights).toHaveLength(NightlyPrices.NIGHTS_MAX);
    expect(nights[0]).toEqual({ night: '2026-11-30', nightlyPrice: 11000 });
    expect(nights.every(each => each.nightlyPrice === 11000)).toBe(true);

    const twice = context();
    expect((await handler.execute(priced, twice.ctx)).isSuccess()).toBe(true);
    expect(twice.published).toEqual([]);
  });
});
