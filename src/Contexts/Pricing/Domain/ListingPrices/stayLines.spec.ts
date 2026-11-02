import { stayLines, StayAsk } from '@Contexts/Pricing/Domain/ListingPrices/stayLines';

/** A stay that starts on 2030-06-01 and is asked for on 2030-05-25: seven days of notice, unless a test says otherwise. */
const stay = (over: Partial<StayAsk> = {}): StayAsk => ({
  guests: 2,
  nights: 7,
  checkIn: '2030-06-01',
  today: '2030-05-25',
  nightsAmount: 70007,
  standing: { weeklyPercent: 0, monthlyPercent: 0 },
  ...over,
});

const discountsOf = (lines: { label: string }[]) => lines.filter(line => line.label.endsWith('discount'));

describe('the lines a stay adds beyond its nights', () => {
  it('gives no discount when none is set, and none to a stay shorter than 7 nights', () => {
    expect(stayLines({ fee: undefined, lastMinute: undefined }, stay())).toEqual([]);
    expect(
      stayLines(
        { fee: undefined, lastMinute: undefined },
        stay({ nights: 6, standing: { weeklyPercent: 10, monthlyPercent: 20 } }),
      ),
    ).toEqual([]);
  });

  it('gives the weekly discount from 7 nights, on the nights only, rounded down to the cent', () => {
    expect(
      stayLines(
        { fee: undefined, lastMinute: undefined },
        stay({ standing: { weeklyPercent: 10, monthlyPercent: 0 } }),
      ),
    ).toEqual([{ label: 'Weekly discount', for: 'host', amount: -7000 }]);
  });

  it('gives the monthly discount instead of the weekly one from 28 nights, and none when the monthly one is zero', () => {
    const standing = { weeklyPercent: 10, monthlyPercent: 20 };
    expect(
      stayLines({ fee: undefined, lastMinute: undefined }, stay({ nights: 28, nightsAmount: 100000, standing })),
    ).toEqual([{ label: 'Monthly discount', for: 'host', amount: -20000 }]);
    expect(
      stayLines(
        { fee: undefined, lastMinute: undefined },
        stay({ nights: 28, standing: { weeklyPercent: 10, monthlyPercent: 0 } }),
      ),
    ).toEqual([]);
  });

  it('gives the last-minute discount to a stay that starts within its days, counted in UTC', () => {
    const lastMinute = { withinDays: 14, percent: 20 };
    expect(
      stayLines({ fee: undefined, lastMinute }, stay({ nights: 2, nightsAmount: 20000, today: '2030-05-18' })),
    ).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -4000 }]);
    // Check-in today, and exactly the days away, both count.
    expect(
      discountsOf(
        stayLines({ fee: undefined, lastMinute }, stay({ nights: 2, nightsAmount: 20000, today: '2030-06-01' })),
      ),
    ).toHaveLength(1);
    expect(
      discountsOf(
        stayLines({ fee: undefined, lastMinute }, stay({ nights: 2, nightsAmount: 20000, today: '2030-05-18' })),
      ),
    ).toHaveLength(1);
  });

  it('gives no last-minute discount beyond its days, or to a check-in already past', () => {
    const lastMinute = { withinDays: 14, percent: 20 };
    expect(stayLines({ fee: undefined, lastMinute }, stay({ today: '2030-05-17' }))).toEqual([]);
    expect(stayLines({ fee: undefined, lastMinute }, stay({ today: '2030-06-02' }))).toEqual([]);
  });

  it('gives the largest discount only: the last-minute one when it is larger than the standing one, the standing one otherwise', () => {
    const lastMinute = { withinDays: 14, percent: 15 };
    expect(
      stayLines({ fee: undefined, lastMinute }, stay({ standing: { weeklyPercent: 10, monthlyPercent: 0 } })),
    ).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -10501 }]);
    expect(
      stayLines({ fee: undefined, lastMinute }, stay({ standing: { weeklyPercent: 20, monthlyPercent: 0 } })),
    ).toEqual([{ label: 'Weekly discount', for: 'host', amount: -14001 }]);
  });

  it('keeps the standing discount on a tie, so the quote keeps its label', () => {
    const lastMinute = { withinDays: 14, percent: 10 };
    expect(
      stayLines({ fee: undefined, lastMinute }, stay({ standing: { weeklyPercent: 10, monthlyPercent: 0 } })),
    ).toEqual([{ label: 'Weekly discount', for: 'host', amount: -7000 }]);
  });

  it('gives the last-minute discount when the standing one is zero, and no line when both are zero', () => {
    const lastMinute = { withinDays: 14, percent: 10 };
    expect(stayLines({ fee: undefined, lastMinute }, stay({ nights: 28, nightsAmount: 100000 }))).toEqual([
      { label: 'Last-minute discount', for: 'host', amount: -10000 },
    ]);
    expect(stayLines({ fee: undefined, lastMinute: { withinDays: 14, percent: 0 } }, stay())).toEqual([]);
  });

  it('puts the discount before the extra guests, and does not discount the extra guests', () => {
    const lastMinute = { withinDays: 14, percent: 50 };
    const fee = { fromGuests: 1, perGuestPerNight: 1000 };
    expect(stayLines({ fee, lastMinute }, stay({ guests: 3, nights: 2, nightsAmount: 20000 }))).toEqual([
      { label: 'Last-minute discount', for: 'host', amount: -10000 },
      { label: 'Extra guests', for: 'host', amount: 2 * 2 * 1000 },
    ]);
  });
});
