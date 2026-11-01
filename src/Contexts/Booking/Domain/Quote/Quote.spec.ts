import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Quote, QuoteTerms } from '@Contexts/Booking/Domain/Quote/Quote';

/** The price of every night from 2030-05-01 to the end of 2030: the default terms of each stay these tests give. */
const everyNight = (nightlyPrice: number) =>
  Array.from({ length: 245 }, (_, index) => ({
    night: new Date(Date.UTC(2030, 4, 1) + index * 86_400_000).toISOString().slice(0, 10),
    nightlyPrice,
  }));

const EVERY_DAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const terms = (overrides: Partial<QuoteTerms> = {}): QuoteTerms => ({
  published: true,
  capacity: 4,
  nightlyPrices: everyNight(10000),
  cleaningFee: 2500,
  touristTax: 200,
  cancellationPolicy: 'moderate',
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  minNights: 1,
  maxNights: 30,
  discounts: { weeklyPercent: 0, monthlyPercent: 0 },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: { checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY },
  ...overrides,
});

/** A stay from 2030-06-01 up to 2030-06-04: three nights. The clock is the day before, so the stay is not in the past. */
const stay = NightRange.from({ from: '2030-06-01', to: '2030-06-04' });
const at = new Date('2030-05-31T10:00:00Z');

const quoteOf = (overrides: Partial<Parameters<typeof Quote.create>[0]> = {}) => {
  const result = Quote.create({
    listingId: 'listing-1',
    travellerId: 'traveller-1',
    stay: stay.data!,
    guests: 2,
    terms: terms(),
    blockedNights: [],
    ttlSeconds: 1800,
    at,
    ...overrides,
  });
  return result;
};

describe('Quote', () => {
  it('names every euro line by line, with the platform share at zero, and totals them', () => {
    const quote = quoteOf();
    expect(quote.isFailure()).toBe(false);
    const snapshot = quote.data!.toSnapshot();

    expect(snapshot.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 30000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 2 * 3 * 200 },
      { label: 'OpenStay share', for: 'platform', amount: 0 },
    ]);
    expect(snapshot.total).toBe(30000 + 2500 + 1200);
    expect(snapshot.nights).toBe(3);
  });

  it('is valid for the time given, from the moment it is given', () => {
    const snapshot = quoteOf({ ttlSeconds: 1800 }).data!.toSnapshot();
    expect(snapshot.validUntil).toBe('2030-05-31T10:30:00.000Z');
  });

  it('records the creation of the quote, with its id and the traveller', () => {
    const quote = quoteOf().data!;
    expect(quote.id.value).toBeTruthy();
    expect(quote.listingId).toBe('listing-1');
    expect(quote.travellerId).toBe('traveller-1');
  });

  it('is refused for a listing that is not published', () => {
    expect(quoteOf({ terms: terms({ published: false }) }).error?.type).toBe('QuoteListingNotPublished');
  });

  it('is refused for a number of guests that is not a whole number of one or more', () => {
    expect(quoteOf({ guests: 0 }).error?.type).toBe('GuestsInvalid');
    expect(quoteOf({ guests: 1.5 }).error?.type).toBe('GuestsInvalid');
  });

  it('is refused for more guests than the listing takes', () => {
    expect(quoteOf({ guests: 5 }).error?.type).toBe('GuestsOverCapacity');
  });

  it('is refused for a check-in before today', () => {
    const past = NightRange.from({ from: '2030-05-30', to: '2030-06-01' }).data!;
    expect(quoteOf({ stay: past }).error?.type).toBe('CheckInInPast');
  });

  it('is refused for a stay shorter or longer than the listing takes', () => {
    expect(quoteOf({ terms: terms({ minNights: 4 }) }).error?.type).toBe('StayLengthOutOfLimits');
    expect(quoteOf({ terms: terms({ maxNights: 2 }) }).error?.type).toBe('StayLengthOutOfLimits');
  });

  it('is refused when one of the nights cannot be booked, and names the night', () => {
    const refused = quoteOf({ blockedNights: ['2030-06-02'] });
    expect(refused.error?.type).toBe('NightUnavailable');
    expect(refused.error?.context).toEqual({ night: '2030-06-02' });
  });

  it('keeps the tourist tax at zero when the host has declared none', () => {
    const snapshot = quoteOf({ terms: terms({ touristTax: 0 }) }).data!.toSnapshot();
    expect(snapshot.lines.find(line => line.label === 'Tourist tax')?.amount).toBe(0);
  });

  it('does not change after it is given: a later change to the terms does not reach it', () => {
    const terms1 = terms();
    const quote = quoteOf({ terms: terms1 }).data!;
    terms1.nightlyPrices = everyNight(99999);
    expect(quote.toSnapshot().lines[0].amount).toBe(30000);
  });

  it('charges each night its own price: the nights line is the sum of the prices of the nights', () => {
    const priced = terms({
      nightlyPrices: [
        { night: '2030-06-01', nightlyPrice: 10000 },
        { night: '2030-06-02', nightlyPrice: 12000 },
        { night: '2030-06-03', nightlyPrice: 9000 },
      ],
    });
    const quote = quoteOf({ terms: priced }).data!;
    expect(quote.toSnapshot().lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 31000 });
  });

  describe('the discounts for a longer stay', () => {
    /** A stay of `nights` nights from 2030-06-01. */
    const stayOf = (nights: number) => {
      const to = new Date(Date.UTC(2030, 5, 1) + nights * 86_400_000).toISOString().slice(0, 10);
      return NightRange.from({ from: '2030-06-01', to }).data!;
    };
    const discountOf = (snapshot: ReturnType<NonNullable<ReturnType<typeof quoteOf>['data']>['toSnapshot']>) =>
      snapshot.lines.filter(line => line.label.endsWith('discount'));

    it('gives the weekly discount from 7 nights, on the nights only, as a negative line of its own', () => {
      const quote = quoteOf({
        stay: stayOf(7),
        terms: terms({ discounts: { weeklyPercent: 10, monthlyPercent: 0 } }),
      }).data!;
      const snapshot = quote.toSnapshot();

      expect(snapshot.lines).toEqual([
        { label: 'Nights', for: 'host', amount: 70000 },
        { label: 'Weekly discount', for: 'host', amount: -7000 },
        { label: 'Cleaning fee', for: 'host', amount: 2500 },
        { label: 'Tourist tax', for: 'external', amount: 2 * 7 * 200 },
        { label: 'OpenStay share', for: 'platform', amount: 0 },
      ]);
      expect(snapshot.total).toBe(70000 - 7000 + 2500 + 2800);
    });

    it('rounds the discount down to the cent before it is made negative: 10 % of 70 007 cents is −7 000', () => {
      const quote = quoteOf({
        stay: stayOf(7),
        terms: terms({
          nightlyPrices: [
            ...Array.from({ length: 6 }, (_, i) => ({ night: `2030-06-0${i + 1}`, nightlyPrice: 10000 })),
            {
              night: '2030-06-07',
              nightlyPrice: 10007,
            },
          ],
          discounts: { weeklyPercent: 10, monthlyPercent: 0 },
        }),
      }).data!;
      expect(discountOf(quote.toSnapshot())).toEqual([{ label: 'Weekly discount', for: 'host', amount: -7000 }]);
    });

    it('gives no discount to a stay shorter than 7 nights', () => {
      const quote = quoteOf({
        stay: stayOf(6),
        terms: terms({ discounts: { weeklyPercent: 10, monthlyPercent: 20 } }),
      }).data!;
      expect(discountOf(quote.toSnapshot())).toEqual([]);
    });

    it('gives the monthly discount instead of the weekly one from 28 nights', () => {
      const quote = quoteOf({
        stay: stayOf(28),
        terms: terms({ discounts: { weeklyPercent: 10, monthlyPercent: 20 } }),
      }).data!;
      expect(discountOf(quote.toSnapshot())).toEqual([{ label: 'Monthly discount', for: 'host', amount: -56000 }]);
    });

    it('gives no discount from 28 nights when the monthly one is zero, even if the weekly one is set', () => {
      const quote = quoteOf({
        stay: stayOf(28),
        terms: terms({ discounts: { weeklyPercent: 10, monthlyPercent: 0 } }),
      }).data!;
      expect(discountOf(quote.toSnapshot())).toEqual([]);
    });
  });
});

describe('a quote and the booking window of the listing', () => {
  // The clock is 2029-01-01, so a stay that starts on 2030-06-01 is 516 days ahead: too far for a year's advance.
  const earlier = new Date('2029-01-01T10:00:00Z');

  it('is refused for a stay that starts with less notice than the listing takes', () => {
    const result = quoteOf({
      at: earlier,
      stay: NightRange.from({ from: '2029-01-02', to: '2029-01-04' }).data!,
      terms: terms({ bookingWindow: { minNoticeDays: 2, maxAdvanceDays: 365 } }),
    });
    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe('StayOutsideBookingWindow');
  });

  it('is given for a stay that starts with exactly the notice the listing takes', () => {
    const result = quoteOf({
      at: earlier,
      stay: NightRange.from({ from: '2029-01-03', to: '2029-01-05' }).data!,
      terms: terms({
        nightlyPrices: [
          { night: '2029-01-03', nightlyPrice: 10000 },
          { night: '2029-01-04', nightlyPrice: 10000 },
        ],
        bookingWindow: { minNoticeDays: 2, maxAdvanceDays: 365 },
      }),
    });
    expect(result.isSuccess()).toBe(true);
  });

  it('is refused for a stay that starts further ahead than the listing takes', () => {
    const result = quoteOf({ at: earlier, terms: terms({ bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 } }) });
    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe('StayOutsideBookingWindow');
  });

  it('is given for a stay exactly as far ahead as the listing takes', () => {
    const result = quoteOf({ at: earlier, terms: terms({ bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 517 } }) });
    expect(result.isSuccess()).toBe(true);
  });
});
