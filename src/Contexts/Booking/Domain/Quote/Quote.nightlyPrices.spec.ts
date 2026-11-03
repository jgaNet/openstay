import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { DEFAULT_HOUSE_RULES, Quote, QuotedTerms, QuoteRequest } from '@Contexts/Booking/Domain/Quote/Quote';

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

/** A quote of `from` for `nights` nights, given at AT. */
function quoteOf(from: string, nights: number, terms: QuotedTerms): Quote {
  const to = new Date(Date.parse(`${from}T00:00:00.000Z`) + nights * 86_400_000).toISOString().slice(0, 10);
  const range = NightRange.create({ from, to });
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
  return quote.data;
}

describe('Quote nightly prices (feature 44)', () => {
  it('give each night of the stay in date order, at its season price or the listing nightly price', () => {
    const quote = quoteOf('2026-11-15', 3, listing({ nightPrices: [{ date: '2026-11-16', nightlyPrice: 15000 }] }));

    expect(quote.nightlyPrices).toEqual([
      { date: '2026-11-15', price: 10000 },
      { date: '2026-11-16', price: 15000 },
      { date: '2026-11-17', price: 10000 },
    ]);
  });

  it('add up to the amount of the nights line', () => {
    const quote = quoteOf('2026-11-15', 3, listing({ nightPrices: [{ date: '2026-11-16', nightlyPrice: 15000 }] }));
    const nightsLine = quote.lines.find(line => line.label === 'Nights');

    expect(nightsLine?.amount).toBe(35000);
    expect(quote.nightlyPrices.reduce((sum, night) => sum + night.price, 0)).toBe(nightsLine?.amount);
  });

  it('are given before any discount: a long stay keeps each night at its price, and its discount is one line of its own', () => {
    const quote = quoteOf('2026-11-15', 7, listing());

    expect(quote.nightlyPrices).toHaveLength(7);
    expect(quote.nightlyPrices.every(night => night.price === 10000)).toBe(true);
    expect(quote.lines.find(line => line.label === 'Weekly discount')?.amount).toBe(-7000);
  });

  it('are kept with the quote, as they were given', () => {
    const quote = quoteOf('2026-11-15', 2, listing());
    const reread = Quote.fromSnapshot(quote.toSnapshot());

    expect(reread.nightlyPrices).toEqual(quote.nightlyPrices);
    expect(reread.nightlyPrices).toEqual([
      { date: '2026-11-15', price: 10000 },
      { date: '2026-11-16', price: 10000 },
    ]);
  });
});
