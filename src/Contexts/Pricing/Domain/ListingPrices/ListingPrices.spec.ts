import { ExtraGuestFee } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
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
      version: 3,
    });
    expect(prices.toSnapshot()).toEqual({
      id: 'a-id',
      listingId: 'loft-1',
      extraGuests: { fromGuests: 2, perGuestPerNight: 5 },
      version: 3,
    });
    expect(prices.pullDomainEvents()).toHaveLength(0);
    expect(() =>
      ListingPrices.fromSnapshot({
        id: 'a-id',
        listingId: 'loft-1',
        extraGuests: { fromGuests: 0, perGuestPerNight: 5 },
        version: 1,
      }),
    ).toThrow();
  });
});
