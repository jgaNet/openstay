import { stayPriceLines } from './StayPriceLines';

const none = { weeklyPercent: 0, monthlyPercent: 0 };
/** The stay is a long way off: no last-minute discount applies to it. */
const far = 60;

describe('stayPriceLines', () => {
  it('has the nights for the host, and no extra guests line for a stay within the guests the listing includes', () => {
    expect(
      stayPriceLines({
        nights: 3,
        guests: 2,
        daysToCheckIn: far,
        nightsAmount: 30000,
        discounts: none,
        lastMinute: null,
        extraGuests: { fromGuests: 2, perGuestPerNight: 1500 },
      }),
    ).toEqual([{ label: 'Nights', for: 'host', amount: 30000 }]);
  });

  it('has an extra guests line of the guests above the number included, each night, for the host', () => {
    expect(
      stayPriceLines({
        nights: 3,
        guests: 4,
        daysToCheckIn: far,
        nightsAmount: 30000,
        discounts: none,
        lastMinute: null,
        extraGuests: { fromGuests: 2, perGuestPerNight: 1500 },
      }),
    ).toEqual([
      { label: 'Nights', for: 'host', amount: 30000 },
      { label: 'Extra guests', for: 'host', amount: 2 * 3 * 1500 },
    ]);
  });

  it('has no extra guests line when the fee is 0, or the listing states none', () => {
    expect(
      stayPriceLines({
        nights: 3,
        guests: 4,
        daysToCheckIn: far,
        nightsAmount: 30000,
        discounts: none,
        lastMinute: null,
        extraGuests: { fromGuests: 2, perGuestPerNight: 0 },
      }),
    ).toHaveLength(1);
    expect(
      stayPriceLines({
        nights: 3,
        guests: 4,
        daysToCheckIn: far,
        nightsAmount: 30000,
        discounts: none,
        lastMinute: null,
        extraGuests: null,
      }),
    ).toHaveLength(1);
  });

  it('is never discounted: the discount applies to the nights only', () => {
    const lines = stayPriceLines({
      nights: 7,
      guests: 4,
      daysToCheckIn: far,
      nightsAmount: 70000,
      discounts: { weeklyPercent: 10, monthlyPercent: 0 },
      lastMinute: null,
      extraGuests: { fromGuests: 2, perGuestPerNight: 1000 },
    });
    expect(lines).toEqual([
      { label: 'Nights', for: 'host', amount: 70000 },
      { label: 'Weekly discount', for: 'host', amount: -7000 },
      { label: 'Extra guests', for: 'host', amount: 2 * 7 * 1000 },
    ]);
  });

  it('is never discounted by the last-minute discount either', () => {
    const lines = stayPriceLines({
      nights: 2,
      guests: 4,
      daysToCheckIn: 1,
      nightsAmount: 20000,
      discounts: none,
      lastMinute: { withinDays: 3, percent: 10 },
      extraGuests: { fromGuests: 2, perGuestPerNight: 1000 },
    });
    expect(lines).toEqual([
      { label: 'Nights', for: 'host', amount: 20000 },
      { label: 'Last-minute discount', for: 'host', amount: -2000 },
      { label: 'Extra guests', for: 'host', amount: 2 * 2 * 1000 },
    ]);
  });
});
