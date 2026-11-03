import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { DEFAULT_HOUSE_RULES, Quote, QuotedTerms, QuoteLine, QuoteRequest } from '@Contexts/Booking/Domain/Quote/Quote';

/** A date a number of nights after 15 November 2026, the day the fixed moment of these tests is 14 days before. */
const checkOutAfter = (nights: number) => new Date(Date.UTC(2026, 10, 15 + nights)).toISOString().slice(0, 10);
const AT = '2026-11-01T10:00:00.000Z';
const ALL_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

function listing(changes: Partial<QuotedTerms> = {}): QuotedTerms {
  return {
    id: 'loft-1',
    hostId: 'host-1',
    status: 'published',
    capacity: 4,
    nightlyPrice: 10000,
    cleaningFee: 3000,
    cancellationPolicy: 'moderate',
    touristTax: 0,
    minNights: 1,
    maxNights: 365,
    houseRules: { ...DEFAULT_HOUSE_RULES },
    discounts: { weeklyPercent: 10, monthlyPercent: 20 },
    bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
    arrivalDays: { checkInDays: ALL_DAYS, checkOutDays: ALL_DAYS },
    ...changes,
  };
}

function quoteOf(nights: number, terms: QuotedTerms): QuoteLine[] {
  const range = NightRange.create({ from: '2026-11-15', to: checkOutAfter(nights) });
  if (range.isFailure()) throw new Error('the fixture is valid');
  const request: QuoteRequest = {
    travellerId: 'traveller-1',
    isTraveller: true,
    listing: terms,
    range: range.data,
    guests: 2,
    nightsFree: true,
  };
  const quote = Quote.create({ request, ttlSeconds: 1800, at: AT });
  if (quote.isFailure()) throw new Error(`the quote is given: ${quote.error.type}`);
  return quote.data.lines;
}

const discountOf = (lines: QuoteLine[]) => lines.find(line => line.label.endsWith('discount'));

describe('Quote discounts', () => {
  it('take nothing off a stay shorter than 7 nights', () => {
    expect(discountOf(quoteOf(6, listing()))).toBeUndefined();
  });

  it('take the weekly discount off the nights of a stay of 7 nights or more, as a line of its own, for the host', () => {
    const lines = quoteOf(7, listing());
    expect(lines).toEqual([
      { label: 'Nights', for: 'host', amount: 70000 },
      { label: 'Weekly discount', for: 'host', amount: -7000 },
      { label: 'Cleaning fee', for: 'host', amount: 3000 },
      { label: 'Tourist tax', for: 'external', amount: 0 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
  });

  it('take the monthly discount instead of the weekly one from 28 nights', () => {
    const lines = quoteOf(28, listing());
    expect(discountOf(lines)).toEqual({ label: 'Monthly discount', for: 'host', amount: -56000 });
    expect(lines.filter(line => line.label.includes('discount'))).toHaveLength(1);
  });

  it('round the discount down to the cent before it is made negative', () => {
    // 7 nights at 10 001 cents is 70 007 cents: 10 % of it is 7 000.7, a line of −7 000.
    const lines = quoteOf(7, listing({ nightlyPrice: 10001 }));
    expect(discountOf(lines)?.amount).toBe(-7000);
  });

  it('apply to the nights only, and a total is the sum of the lines', () => {
    const lines = quoteOf(7, listing({ cleaningFee: 5000, touristTax: 300 }));
    const total = lines.reduce((sum, line) => sum + line.amount, 0);
    expect(total).toBe(70000 - 7000 + 5000 + 7 * 2 * 300);
    expect(lines.find(line => line.label === 'Cleaning fee')?.amount).toBe(5000);
  });

  it('take no line when the discount that applies is 0 percent', () => {
    expect(discountOf(quoteOf(7, listing({ discounts: { weeklyPercent: 0, monthlyPercent: 20 } })))).toBeUndefined();
    expect(discountOf(quoteOf(28, listing({ discounts: { weeklyPercent: 10, monthlyPercent: 0 } })))).toBeUndefined();
  });
});

describe('Quote booking window', () => {
  // The check-in is 14 days after the moment of the fixture (AT), so the notice of these stays is 14 days.
  const refusalOf = (terms: QuotedTerms) => {
    const range = NightRange.create({ from: '2026-11-15', to: checkOutAfter(2) });
    if (range.isFailure()) throw new Error('the fixture is valid');
    const quote = Quote.create({
      request: {
        travellerId: 'traveller-1',
        isTraveller: true,
        listing: terms,
        range: range.data,
        guests: 2,
        nightsFree: true,
      },
      ttlSeconds: 1800,
      at: AT,
    });
    return quote.isFailure() ? quote.error.type : 'ok';
  };

  it('is given for a stay with the notice and the advance the window takes', () => {
    expect(refusalOf(listing({ bookingWindow: { minNoticeDays: 14, maxAdvanceDays: 14 } }))).toBe('ok');
  });

  it('is refused for a stay with less notice than the listing takes', () => {
    expect(refusalOf(listing({ bookingWindow: { minNoticeDays: 15, maxAdvanceDays: 365 } }))).toBe('NoticeTooShort');
  });

  it('is refused for a stay that starts further ahead than the listing takes', () => {
    expect(refusalOf(listing({ bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 13 } }))).toBe('AdvanceTooLong');
  });
});

describe('Quote arrival days', () => {
  // The stay below starts on Sunday 15 November 2026 and ends on Tuesday 17 November 2026, in UTC (ADR 22).
  const refusalOf = (terms: QuotedTerms) => {
    const range = NightRange.create({ from: '2026-11-15', to: checkOutAfter(2) });
    if (range.isFailure()) throw new Error('the fixture is valid');
    const quote = Quote.create({
      request: {
        travellerId: 'traveller-1',
        isTraveller: true,
        listing: terms,
        range: range.data,
        guests: 2,
        nightsFree: true,
      },
      ttlSeconds: 1800,
      at: AT,
    });
    return quote.isFailure() ? quote.error.type : 'ok';
  };

  it('is given for a stay that starts and ends on the days the listing takes', () => {
    expect(refusalOf(listing({ arrivalDays: { checkInDays: ['sunday'], checkOutDays: ['tuesday'] } }))).toBe('ok');
  });

  it('is refused for a stay that starts on a day the listing does not take', () => {
    expect(refusalOf(listing({ arrivalDays: { checkInDays: ['saturday'], checkOutDays: ALL_DAYS } }))).toBe(
      'CheckInDayNotAllowed',
    );
  });

  it('is refused for a stay that ends on a day the listing does not take', () => {
    expect(refusalOf(listing({ arrivalDays: { checkInDays: ALL_DAYS, checkOutDays: ['monday'] } }))).toBe(
      'CheckOutDayNotAllowed',
    );
  });
});

describe('Quote extra guests', () => {
  const linesFor = (guests: number, extraGuests: QuoteRequest['extraGuests'], nights = 7, terms = listing()) => {
    const range = NightRange.create({ from: '2026-11-15', to: checkOutAfter(nights) });
    if (range.isFailure()) throw new Error('the fixture is valid');
    const quote = Quote.create({
      request: {
        travellerId: 'traveller-1',
        isTraveller: true,
        listing: terms,
        range: range.data,
        guests,
        nightsFree: true,
        extraGuests,
      },
      ttlSeconds: 1800,
      at: AT,
    });
    if (quote.isFailure()) throw new Error(`the quote is given: ${quote.error.type}`);
    return quote.data.lines;
  };
  const extraOf = (lines: QuoteLine[]) => lines.find(line => line.label === 'Extra guests');

  it('are a line of their own for the host: the guests above, times the nights, times the fee', () => {
    const lines = linesFor(4, { fromGuests: 2, perGuestPerNight: 1500 });
    expect(extraOf(lines)).toEqual({ label: 'Extra guests', for: 'host', amount: 2 * 7 * 1500 });
  });

  it('are not discounted', () => {
    const lines = linesFor(3, { fromGuests: 2, perGuestPerNight: 1000 });
    expect(lines.find(line => line.label === 'Weekly discount')?.amount).toBe(-7000);
    expect(extraOf(lines)?.amount).toBe(7000);
  });

  it('have no line for a stay of as many guests as the price includes or fewer, a fee of 0, or no fee', () => {
    expect(extraOf(linesFor(2, { fromGuests: 2, perGuestPerNight: 1500 }))).toBeUndefined();
    expect(extraOf(linesFor(1, { fromGuests: 2, perGuestPerNight: 1500 }))).toBeUndefined();
    expect(extraOf(linesFor(4, { fromGuests: 2, perGuestPerNight: 0 }))).toBeUndefined();
    expect(extraOf(linesFor(4, null))).toBeUndefined();
    expect(extraOf(linesFor(4, undefined))).toBeUndefined();
  });

  it('are in the total', () => {
    const lines = linesFor(4, { fromGuests: 2, perGuestPerNight: 1500 }, 2);
    expect(lines.reduce((sum, line) => sum + line.amount, 0)).toBe(20000 + 3000 + 2 * 2 * 1500);
  });
});
