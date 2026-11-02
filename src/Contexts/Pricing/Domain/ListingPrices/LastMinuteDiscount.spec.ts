import { lastMinuteDiscountOf } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';

describe('the last-minute discount', () => {
  it('reaches from 1 to 30 days and takes from 0 to 50 per cent, as whole numbers', () => {
    for (const ok of [
      { withinDays: 1, percent: 0 },
      { withinDays: 30, percent: 50 },
      { withinDays: 14, percent: 20 },
    ]) {
      expect(lastMinuteDiscountOf(ok).isFailure()).toBe(false);
    }
    for (const bad of [
      { withinDays: 0, percent: 10 },
      { withinDays: 31, percent: 10 },
      { withinDays: 2.5, percent: 10 },
      { withinDays: 14, percent: -1 },
      { withinDays: 14, percent: 51 },
      { withinDays: 14, percent: 10.5 },
    ]) {
      expect(lastMinuteDiscountOf(bad).isFailure()).toBe(true);
    }
  });
});

describe('ListingPrices and its last-minute discount', () => {
  it('has none until its host sets one, and records LastMinuteDiscountSet with its terms', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    expect(prices.lastMinuteDiscount).toBeUndefined();

    expect(prices.setLastMinuteDiscount({ withinDays: 14, percent: 20 }).isFailure()).toBe(false);
    expect(prices.lastMinuteDiscount).toEqual({ withinDays: 14, percent: 20 });
    const events = prices.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual({ listingId: 'listing-1', withinDays: 14, percent: 20 });
  });

  it('changes nothing and records nothing when the discount it has is set again, and keeps it when a new one is refused', () => {
    const prices = ListingPrices.fromSnapshot({
      id: 'prices-1',
      listingId: 'listing-1',
      version: 2,
      extraGuestFee: null,
      lastMinuteDiscount: { withinDays: 14, percent: 20 },
    });

    expect(prices.setLastMinuteDiscount({ withinDays: 14, percent: 20 }).isFailure()).toBe(false);
    expect(prices.setLastMinuteDiscount({ withinDays: 0, percent: 20 }).isFailure()).toBe(true);
    expect(prices.lastMinuteDiscount).toEqual({ withinDays: 14, percent: 20 });
    expect(prices.pullDomainEvents()).toHaveLength(0);
    expect(prices.toSnapshot().lastMinuteDiscount).toEqual({ withinDays: 14, percent: 20 });
  });
});
