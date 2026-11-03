import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import {
  DEFAULT_HOUSE_RULES,
  PromotionCodeTerms,
  Quote,
  QuotedTerms,
  QuoteLine,
  QuoteRequest,
} from '@Contexts/Booking/Domain/Quote/Quote';

/** A promotion code of feature 43: a quote takes its discount only when it is the largest, keeps its text, and is refused when unusable. */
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

function request(nights: number, changes: Partial<QuoteRequest> = {}): QuoteRequest {
  const range = NightRange.create({ from: '2026-11-15', to: checkOutAfter(nights) });
  if (range.isFailure()) throw new Error('the fixture is valid');
  return {
    travellerId: 'traveller-1',
    isTraveller: true,
    listing: listing({ discounts: { weeklyPercent: 0, monthlyPercent: 0 } }),
    range: range.data,
    guests: 2,
    nightsFree: true,
    ...changes,
  };
}

const CODE: PromotionCodeTerms = { code: 'SUMMER20', percent: 20, usesLeft: 2 };

function given(nights: number, changes: Partial<QuoteRequest> = {}) {
  const quote = Quote.create({ request: request(nights, changes), ttlSeconds: 1800, at: AT });
  if (quote.isFailure()) throw new Error(`the quote is given: ${quote.error.type}`);
  return quote.data;
}

const discounts = (lines: QuoteLine[]) => lines.filter(line => line.label.includes('discount'));

describe('Quote with a promotion code', () => {
  it('takes the code discount off the nights as a line of its own, and keeps the code in capitals', () => {
    const quote = given(3, { code: 'summer20', promotionCode: CODE });
    expect(discounts(quote.lines)).toEqual([{ label: 'Promotion code discount', for: 'host', amount: -6000 }]);
    expect(quote.code).toBe('SUMMER20');
    expect(quote.total).toBe(30000 + 3000 - 6000);
  });

  it('keeps no code when no code was given, and takes no discount for it', () => {
    const quote = given(3);
    expect(quote.code).toBeNull();
    expect(discounts(quote.lines)).toEqual([]);
  });

  it('refuses a code that is unknown on the listing, or that has no use left', () => {
    const unknown = Quote.create({
      request: request(3, { code: 'NOPE1234', promotionCode: null }),
      ttlSeconds: 1800,
      at: AT,
    });
    expect(unknown.isFailure() && unknown.error.type).toBe('PromotionCodeNotUsable');

    const spent = Quote.create({
      request: request(3, { code: 'SUMMER20', promotionCode: { ...CODE, usesLeft: 0 } }),
      ttlSeconds: 1800,
      at: AT,
    });
    expect(spent.isFailure() && spent.error.type).toBe('PromotionCodeNotUsable');
  });

  it('takes the code instead of a weekly discount when it is the larger, and keeps its text', () => {
    const quote = given(7, {
      listing: listing({ discounts: { weeklyPercent: 10, monthlyPercent: 0 } }),
      code: 'SUMMER20',
      promotionCode: CODE,
    });
    expect(discounts(quote.lines)).toEqual([{ label: 'Promotion code discount', for: 'host', amount: -14000 }]);
    expect(quote.code).toBe('SUMMER20');
  });

  it('keeps the other discount, and no code, when the code is not the largest; ties keep the discount the stay showed', () => {
    const smaller = given(7, {
      listing: listing({ discounts: { weeklyPercent: 25, monthlyPercent: 0 } }),
      code: 'SUMMER20',
      promotionCode: CODE,
    });
    expect(discounts(smaller.lines)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -17500 }]);
    expect(smaller.code).toBeNull();

    const tied = given(7, {
      listing: listing({ discounts: { weeklyPercent: 20, monthlyPercent: 0 } }),
      code: 'SUMMER20',
      promotionCode: CODE,
    });
    expect(discounts(tied.lines).map(line => line.label)).toEqual(['Weekly discount']);
    expect(tied.code).toBeNull();
  });
});
