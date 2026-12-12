import { ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { RoomTypeRatesSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

import { ListingFacts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';

import { RoomTypeRatesSetIntegrationEventHandler } from './RoomTypeRatesSetIntegrationEventHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');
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

const rates = (nights: { date: string; price: number }[]) =>
  RoomTypeRatesSetIntegrationEvent.set({
    roomTypeId: 'type-1',
    unitIds: ['unit-1', 'unit-2', 'free', 'yen', 'gone'],
    currency: 'EUR',
    nights,
    at: NOW.toISOString(),
  });

describe('RoomTypeRatesSetIntegrationEventHandler (Hotels → Pricing, the hotel-distribution storm)', () => {
  it('prices each unit’s nights from today at the channel manager’s rate, as its host would, once however often it is told', async () => {
    const prices = new Prices();
    const byListing: Record<string, ListingFacts> = {
      'unit-1': facts(),
      'unit-2': facts(),
      free: facts({ free: true }),
      yen: facts({ currency: 'JPY' }),
    };
    const handler = new RoomTypeRatesSetIntegrationEventHandler(
      prices as unknown as IListingPricesRepository,
      { findListing: async id => byListing[id] ?? null },
      () => NOW,
    );
    const priced = rates([
      { date: '2027-02-28', price: 9900 },
      { date: '2027-03-02', price: 9500 },
      { date: '2027-03-03', price: 12000 },
    ]);

    const first = context();
    expect((await handler.execute(priced, first.ctx)).isSuccess()).toBe(true);
    expect(first.published.map(each => each.name)).toEqual(['NightlyPricesSetEvent', 'NightlyPricesSetEvent']);
    expect([...prices.kept.keys()]).toEqual(['unit-1', 'unit-2']);
    expect((prices.kept.get('unit-1') as ListingPrices).seasonalPrices.nights).toEqual([
      { night: '2027-03-02', nightlyPrice: 9500 },
      { night: '2027-03-03', nightlyPrice: 12000 },
    ]);

    const twice = context();
    expect((await handler.execute(priced, twice.ctx)).isSuccess()).toBe(true);
    expect(twice.published).toEqual([]);
  });

  it('leaves the units as they are when Pricing refuses the prices, rather than trying them again for ever', async () => {
    const prices = new Prices();
    const handler = new RoomTypeRatesSetIntegrationEventHandler(
      prices as unknown as IListingPricesRepository,
      { findListing: async () => facts() },
      () => NOW,
    );
    const refused = context();
    expect((await handler.execute(rates([{ date: '2027-03-02', price: 0 }]), refused.ctx)).isSuccess()).toBe(true);
    expect(refused.published).toEqual([]);
  });
});
