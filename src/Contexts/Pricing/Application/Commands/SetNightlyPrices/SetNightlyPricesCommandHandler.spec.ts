import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';

import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { ListingFacts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

import { SetNightlyPricesCommandEvent } from './SetNightlyPricesCommandEvent';
import { SetNightlyPricesCommandHandler } from './SetNightlyPricesCommandHandler';

/**
 * Setting nightly prices through the handler: what is past is decided on the clock the wiring passes (Port Ouvert's now), never the
 * machine's, and only the listing's host or a manager of its organisation sets them.
 */
const host = Id.generate();
const facts: ListingFacts = {
  hostId: host.value,
  nightlyPrice: 10000,
  free: false,
  currency: 'EUR',
  archived: false,
  managesOrganisation: false,
  visibleToCaller: true,
};

function pricesInMemory(): IListingPricesRepository & { saved: ListingPrices[] } {
  const saved: ListingPrices[] = [];
  return {
    saved,
    async findByListing() {
      return null;
    },
    async save(prices) {
      saved.push(prices);
      return Result.ok();
    },
  };
}

const as = (subjectId: string) =>
  new ExecutionContext({
    traceId: 'trace',
    auth: { subjectId, role: 'USER' },
    eventBus: new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }),
  });

const set = (date: string) =>
  SetNightlyPricesCommandEvent.set({ listingId: 'listing-1', prices: [{ date, nightlyPrice: 12000 }] });

describe('SetNightlyPricesCommandHandler', () => {
  it('decides what is past on the clock it is given', async () => {
    const prices = pricesInMemory();
    const handler = new SetNightlyPricesCommandHandler(
      prices,
      { findListing: async () => facts },
      () => new Date('2030-06-15T12:00:00Z'),
    );

    const past = await handler.execute(set('2030-06-14'), as(host.value));
    expect(past.isFailure() && past.error.type).toBe('NightInThePast');
    expect(prices.saved).toHaveLength(0);

    expect((await handler.execute(set('2030-06-15'), as(host.value))).isSuccess()).toBe(true);
    expect(prices.saved).toHaveLength(1);
  });

  it('is refused to an account that is not the listing’s host, and for a listing that is not there', async () => {
    const prices = pricesInMemory();
    const clock = () => new Date('2030-06-15T12:00:00Z');
    const stranger = await new SetNightlyPricesCommandHandler(
      prices,
      { findListing: async () => facts },
      clock,
    ).execute(set('2030-06-20'), as(Id.generate().value));
    expect(stranger.isFailure()).toBe(true);

    const missing = await new SetNightlyPricesCommandHandler(prices, { findListing: async () => null }, clock).execute(
      set('2030-06-20'),
      as(host.value),
    );
    expect(missing.isFailure() && missing.error.type).toBe('NotFound');
    expect(prices.saved).toHaveLength(0);
  });
});
