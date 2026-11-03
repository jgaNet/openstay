import { ExtraGuestFee } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { LastMinuteDiscount } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';

describe('ExtraGuestFee', () => {
  it('takes 1 to 20 guests and a fee of 0 or more cents', () => {
    expect(ExtraGuestFee.create({ fromGuests: 1, perGuestPerNight: 0 }).isSuccess()).toBe(true);
    expect(ExtraGuestFee.create({ fromGuests: 20, perGuestPerNight: 99999 }).isSuccess()).toBe(true);
  });

  it('refuses guests outside 1 to 20, a negative fee and fractions', () => {
    for (const [fromGuests, perGuestPerNight] of [
      [0, 100],
      [21, 100],
      [2.5, 100],
      [2, -1],
      [2, 1.5],
      [Number.NaN, 100],
    ]) {
      const fee = ExtraGuestFee.create({ fromGuests, perGuestPerNight });
      expect(fee.isFailure() && fee.error.type).toBe('InvalidExtraGuestFee');
    }
  });
});

describe('ListingPrices', () => {
  const fee = (fromGuests: number, perGuestPerNight: number) => {
    const created = ExtraGuestFee.create({ fromGuests, perGuestPerNight });
    if (created.isFailure()) throw new Error('the fixture is valid');
    return created.data;
  };

  it('has no fee until one is set, and the creation records nothing', () => {
    const prices = ListingPrices.create({ listingId: 'loft-1' });
    expect(prices.extraGuests).toBeNull();
    expect(prices.pullDomainEvents()).toHaveLength(0);
  });

  it('sets the fee, replaces it, and records ExtraGuestFeeSet each time', () => {
    const prices = ListingPrices.create({ listingId: 'loft-1' });
    prices.setExtraGuestFee({ fee: fee(2, 1500) });
    prices.setExtraGuestFee({ fee: fee(3, 0) });
    expect(prices.extraGuests).toEqual({ fromGuests: 3, perGuestPerNight: 0 });
    expect(prices.pullDomainEvents().map(event => event.constructor.name)).toEqual([
      'ExtraGuestFeeSetEvent',
      'ExtraGuestFeeSetEvent',
    ]);
  });

  it('is rebuilt from its snapshot, recording nothing, and throws on a corrupted fee', () => {
    const prices = ListingPrices.fromSnapshot({
      id: 'a-id',
      listingId: 'loft-1',
      extraGuests: { fromGuests: 2, perGuestPerNight: 5 },
      lastMinute: null,
      version: 3,
    });
    expect(prices.toSnapshot()).toEqual({
      id: 'a-id',
      listingId: 'loft-1',
      extraGuests: { fromGuests: 2, perGuestPerNight: 5 },
      lastMinute: null,
      version: 3,
    });
    expect(prices.pullDomainEvents()).toHaveLength(0);
    expect(() =>
      ListingPrices.fromSnapshot({
        id: 'a-id',
        listingId: 'loft-1',
        extraGuests: { fromGuests: 0, perGuestPerNight: 5 },
        lastMinute: null,
        version: 1,
      }),
    ).toThrow();
  });
});

describe('LastMinuteDiscount', () => {
  it('takes 1 to 30 days and a percentage from 0 to 50', () => {
    expect(LastMinuteDiscount.create({ withinDays: 1, percent: 0 }).isSuccess()).toBe(true);
    expect(LastMinuteDiscount.create({ withinDays: 30, percent: 50 }).isSuccess()).toBe(true);
  });

  it('refuses days outside 1 to 30, a percentage outside 0 to 50 and fractions', () => {
    for (const [withinDays, percent] of [
      [0, 10],
      [31, 10],
      [2.5, 10],
      [5, -1],
      [5, 51],
      [5, 10.5],
      [Number.NaN, 10],
    ]) {
      const discount = LastMinuteDiscount.create({ withinDays, percent });
      expect(discount.isFailure() && discount.error.type).toBe('InvalidLastMinuteDiscount');
    }
  });
});

describe('ListingPrices last-minute discount', () => {
  const discount = (withinDays: number, percent: number) => {
    const created = LastMinuteDiscount.create({ withinDays, percent });
    if (created.isFailure()) throw new Error('the fixture is valid');
    return created.data;
  };

  it('has no last-minute discount until one is set, and the creation records nothing', () => {
    const prices = ListingPrices.create({ listingId: 'loft-1' });
    expect(prices.lastMinute).toBeNull();
    expect(prices.pullDomainEvents()).toHaveLength(0);
  });

  it('sets the discount, replaces it, and records LastMinuteDiscountSet each time, apart from the fee', () => {
    const prices = ListingPrices.create({ listingId: 'loft-1' });
    prices.setLastMinuteDiscount({ discount: discount(3, 20) });
    prices.setLastMinuteDiscount({ discount: discount(7, 0) });
    expect(prices.lastMinute).toEqual({ withinDays: 7, percent: 0 });
    expect(prices.extraGuests).toBeNull();
    expect(prices.pullDomainEvents().map(event => event.constructor.name)).toEqual([
      'LastMinuteDiscountSetEvent',
      'LastMinuteDiscountSetEvent',
    ]);
  });

  it('is rebuilt from its snapshot with its discount, and throws on a corrupted one', () => {
    const prices = ListingPrices.fromSnapshot({
      id: 'a-id',
      listingId: 'loft-1',
      extraGuests: null,
      lastMinute: { withinDays: 4, percent: 15 },
      version: 2,
    });
    expect(prices.toSnapshot()).toEqual({
      id: 'a-id',
      listingId: 'loft-1',
      extraGuests: null,
      lastMinute: { withinDays: 4, percent: 15 },
      version: 2,
    });
    expect(() =>
      ListingPrices.fromSnapshot({
        id: 'a-id',
        listingId: 'loft-1',
        extraGuests: null,
        lastMinute: { withinDays: 4, percent: 60 },
        version: 1,
      }),
    ).toThrow();
  });
});
