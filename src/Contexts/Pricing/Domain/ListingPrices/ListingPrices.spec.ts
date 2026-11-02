import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { extraGuestLines } from '@Contexts/Pricing/Domain/ListingPrices/extraGuestLines';
import { extraGuestFeeOf } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';

describe('ListingPrices', () => {
  it('has no extra-guest fee until its host sets one', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });

    expect(prices.extraGuestFee).toBeUndefined();
    expect(prices.pullDomainEvents()).toHaveLength(0);
  });

  it('sets the fee and records ExtraGuestFeeSet with its terms', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });

    const set = prices.setExtraGuestFee({ fromGuests: 2, perGuestPerNight: 1500 });

    expect(set.isFailure()).toBe(false);
    expect(prices.extraGuestFee).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
    const events = prices.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual({ listingId: 'listing-1', fromGuests: 2, perGuestPerNight: 1500 });
  });

  it('changes nothing and records nothing when the fee it has is set again', () => {
    const prices = ListingPrices.fromSnapshot({
      id: 'prices-1',
      listingId: 'listing-1',
      version: 3,
      extraGuestFee: { fromGuests: 2, perGuestPerNight: 1500 },
      lastMinuteDiscount: null,
    });

    expect(prices.setExtraGuestFee({ fromGuests: 2, perGuestPerNight: 1500 }).isFailure()).toBe(false);
    expect(prices.pullDomainEvents()).toHaveLength(0);
  });

  it('refuses a fee outside its rule, and keeps the fee it had', () => {
    const prices = ListingPrices.fromSnapshot({
      id: 'prices-1',
      listingId: 'listing-1',
      version: 1,
      extraGuestFee: { fromGuests: 2, perGuestPerNight: 1500 },
      lastMinuteDiscount: null,
    });

    for (const bad of [
      { fromGuests: 0, perGuestPerNight: 1500 },
      { fromGuests: 21, perGuestPerNight: 1500 },
      { fromGuests: 2.5, perGuestPerNight: 1500 },
      { fromGuests: 2, perGuestPerNight: -1 },
      { fromGuests: 2, perGuestPerNight: 10.5 },
    ]) {
      expect(prices.setExtraGuestFee(bad).isFailure()).toBe(true);
    }
    expect(prices.extraGuestFee).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
    expect(prices.pullDomainEvents()).toHaveLength(0);
  });

  it('accepts a fee of zero, and keeps its version when it is rebuilt', () => {
    expect(extraGuestFeeOf({ fromGuests: 1, perGuestPerNight: 0 }).isFailure()).toBe(false);
    expect(extraGuestFeeOf({ fromGuests: 20, perGuestPerNight: 0 }).isFailure()).toBe(false);

    const prices = ListingPrices.fromSnapshot({
      id: 'prices-1',
      listingId: 'listing-1',
      version: 7,
      extraGuestFee: null,
      lastMinuteDiscount: null,
    });
    expect(prices.toSnapshot()).toEqual({
      id: 'prices-1',
      listingId: 'listing-1',
      version: 7,
      extraGuestFee: null,
      lastMinuteDiscount: null,
    });
  });
});

describe('extraGuestLines', () => {
  const fee = { fromGuests: 2, perGuestPerNight: 1500 };

  it('charges the guests above the ones the fee includes, for each night, as one named line for the host', () => {
    expect(extraGuestLines(fee, { guests: 4, nights: 3 })).toEqual([
      { label: 'Extra guests', for: 'host', amount: 2 * 3 * 1500 },
    ]);
  });

  it('has no line for a stay of no more guests than the fee includes, for no fee, or for a fee of zero', () => {
    expect(extraGuestLines(fee, { guests: 2, nights: 3 })).toEqual([]);
    expect(extraGuestLines(fee, { guests: 1, nights: 3 })).toEqual([]);
    expect(extraGuestLines(undefined, { guests: 4, nights: 3 })).toEqual([]);
    expect(extraGuestLines({ fromGuests: 2, perGuestPerNight: 0 }, { guests: 4, nights: 3 })).toEqual([]);
  });
});
