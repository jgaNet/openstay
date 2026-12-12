import { TaxedOutsideStay, TouristTaxRate, touristTaxToDeclare } from './TouristTaxToDeclare';
import { collectsTouristTaxByDefault } from './OutsideChannel';

const nightsOf = (first: string, count: number) =>
  Array.from({ length: count }, (_, i) =>
    new Date(new Date(`${first}T00:00:00Z`).getTime() + i * 86_400_000).toISOString().slice(0, 10),
  );

const stay = (over: Partial<TaxedOutsideStay>): TaxedOutsideStay => ({
  city: 'Lisbon',
  currency: 'EUR',
  channel: null,
  guests: 2,
  amount: null,
  amountCurrency: null,
  nights: nightsOf('2027-04-01', 3),
  ...over,
});

const perGuestNight: TouristTaxRate[] = [{ kind: 'per-guest-night', amount: 200, from: '2026-01-01' }];

describe('The tourist tax a host has to declare (the outside-stays storm)', () => {
  it("counts the nights of the stays whose channel does not collect it, by city and month, at the city's rate", () => {
    const lines = touristTaxToDeclare(
      [
        stay({ channel: 'airbnb' }),
        stay({ channel: 'bookingCom' }),
        stay({ channel: 'phone', guests: null, nights: nightsOf('2027-04-29', 3) }),
        stay({ channel: 'direct', city: 'Porto', nights: nightsOf('2027-12-31', 2) }),
      ],
      '2027',
      collectsTouristTaxByDefault,
      city => (city === 'Lisbon' ? perGuestNight : []),
    );

    expect(lines).toEqual([
      { city: 'Lisbon', month: '2027-04', nights: 5, guestNights: 8, currency: 'EUR', amount: 1600 },
      { city: 'Lisbon', month: '2027-05', nights: 1, guestNights: 1, currency: 'EUR', amount: 200 },
      { city: 'Porto', month: '2027-12', nights: 1, guestNights: 2, currency: 'EUR', amount: 0 },
    ]);
  });

  it('follows what the host says of each channel: airbnb owed when it does not collect, another channel not when it does', () => {
    const says = (channel: string | null) => channel === 'bookingCom';
    const lines = touristTaxToDeclare(
      [stay({ channel: 'airbnb' }), stay({ channel: 'bookingCom' })],
      '2027',
      says,
      () => perGuestNight,
    );

    expect(lines).toEqual([
      { city: 'Lisbon', month: '2027-04', nights: 3, guestNights: 6, currency: 'EUR', amount: 1200 },
    ]);
  });

  it("reads a percent rate on the stay's amount spread over its nights, at most the cap, and nothing without an amount in the listing's currency", () => {
    const rates: TouristTaxRate[] = [
      { kind: 'per-guest-night', amount: 100, from: '2026-01-01' },
      { kind: 'percent', percent: 5, capPerGuestNight: 300, from: '2027-04-02' },
    ];
    const lines = touristTaxToDeclare(
      [
        stay({ amount: 30000, amountCurrency: 'EUR' }),
        stay({ amount: 30000, amountCurrency: 'GBP', nights: nightsOf('2027-04-10', 1) }),
      ],
      '2027',
      () => false,
      () => rates,
    );

    // 2027-04-01: 2 × 100. 2027-04-02 and 03: 10000 a night, 5% over 2 guests is 250 each, so 500. 2027-04-10: no price, 0.
    expect(lines).toEqual([
      { city: 'Lisbon', month: '2027-04', nights: 4, guestNights: 8, currency: 'EUR', amount: 1200 },
    ]);
  });
});
