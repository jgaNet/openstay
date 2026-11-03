import { ExtraGuestFee } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { LastMinuteDiscount } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { NightlyPrices } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPrices';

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
      nights: [],
      version: 3,
    });
    expect(prices.toSnapshot()).toEqual({
      id: 'a-id',
      listingId: 'loft-1',
      extraGuests: { fromGuests: 2, perGuestPerNight: 5 },
      lastMinute: null,
      nights: [],
      version: 3,
    });
    expect(prices.pullDomainEvents()).toHaveLength(0);
    expect(() =>
      ListingPrices.fromSnapshot({
        id: 'a-id',
        listingId: 'loft-1',
        extraGuests: { fromGuests: 0, perGuestPerNight: 5 },
        lastMinute: null,
        nights: [],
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
      nights: [],
      version: 2,
    });
    expect(prices.toSnapshot()).toEqual({
      id: 'a-id',
      listingId: 'loft-1',
      extraGuests: null,
      lastMinute: { withinDays: 4, percent: 15 },
      nights: [],
      version: 2,
    });
    expect(() =>
      ListingPrices.fromSnapshot({
        id: 'a-id',
        listingId: 'loft-1',
        extraGuests: null,
        lastMinute: { withinDays: 4, percent: 60 },
        nights: [],
        version: 1,
      }),
    ).toThrow();
  });
});

describe('NightlyPrices', () => {
  const today = '2098-12-15';

  it('takes 1 to 366 nights from today, each once, at 100 cents or more, in date order', () => {
    const prices = NightlyPrices.create(
      [
        { date: '2098-12-20', nightlyPrice: 15000 },
        { date: '2098-12-15', nightlyPrice: 100 },
      ],
      today,
    );
    expect(prices.isSuccess() && prices.data.details).toEqual([
      { date: '2098-12-15', nightlyPrice: 100 },
      { date: '2098-12-20', nightlyPrice: 15000 },
    ]);
  });

  it('refuses them all for one night given twice, in the past, or under 100 cents', () => {
    const refusal = (nights: { date: string; nightlyPrice: number }[]) => {
      const prices = NightlyPrices.create(nights, today);
      return prices.isFailure() && prices.error.type;
    };
    const fine = { date: '2098-12-20', nightlyPrice: 12000 };
    expect(refusal([fine, { date: '2098-12-20', nightlyPrice: 13000 }])).toBe('NightGivenTwice');
    expect(refusal([fine, { date: '2098-12-14', nightlyPrice: 13000 }])).toBe('NightInThePast');
    expect(refusal([fine, { date: '2098-12-21', nightlyPrice: 99 }])).toBe('InvalidNightlyPrices');
    expect(refusal([fine, { date: '2098-02-30', nightlyPrice: 12000 }])).toBe('InvalidNightlyPrices');
    expect(refusal([])).toBe('InvalidNightlyPrices');
    const year = Array.from({ length: 367 }, (_, day) => ({
      date: new Date(Date.UTC(2099, 0, 1 + day)).toISOString().slice(0, 10),
      nightlyPrice: 12000,
    }));
    expect(refusal(year)).toBe('InvalidNightlyPrices');
    expect(NightlyPrices.create(year.slice(0, 366), today).isSuccess()).toBe(true);
  });
});

describe('ListingPrices.setNightlyPrices', () => {
  const nights = (list: [string, number][]) => {
    const created = NightlyPrices.create(
      list.map(([date, nightlyPrice]) => ({ date, nightlyPrice })),
      '2098-12-15',
    );
    if (created.isFailure()) throw new Error('the fixture is valid');
    return created.data;
  };

  it('replaces the price of the nights given, keeps the others, and records NightlyPricesSet', () => {
    const prices = ListingPrices.create({ listingId: 'loft-1' });
    prices.setNightlyPrices({
      prices: nights([
        ['2098-12-20', 12000],
        ['2098-12-21', 13000],
      ]),
    });
    prices.setNightlyPrices({ prices: nights([['2098-12-21', 9000]]) });
    expect(prices.nights).toEqual([
      { date: '2098-12-20', nightlyPrice: 12000 },
      { date: '2098-12-21', nightlyPrice: 9000 },
    ]);
    const events = prices.pullDomainEvents();
    expect(events.map(event => event.constructor.name)).toEqual(['NightlyPricesSetEvent', 'NightlyPricesSetEvent']);
    expect(events[1].payload).toEqual({ listingId: 'loft-1', prices: [{ date: '2098-12-21', nightlyPrice: 9000 }] });
  });

  it('is rebuilt from its snapshot with its nights, recording nothing', () => {
    const prices = ListingPrices.create({ listingId: 'loft-1' });
    prices.setNightlyPrices({ prices: nights([['2098-12-20', 12000]]) });
    const again = ListingPrices.fromSnapshot(prices.toSnapshot());
    expect(again.nights).toEqual([{ date: '2098-12-20', nightlyPrice: 12000 }]);
    expect(again.pullDomainEvents()).toHaveLength(0);
  });
});
