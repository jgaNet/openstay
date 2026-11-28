import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing } from './Quote';
import { QuoteStay } from './QuoteStay';
import { priceStay } from './StayPrice';
import { CARD_FEE_LABEL, totalOf } from './QuoteReadModels';

/**
 * A price read by anyone says what a quote would say (ADR 102): the same lines for the same stay, the card fee on their total
 * where the country passes it on, the same refusals, except the one about the traveller, since there is none.
 */
const host = Id.generate();
const listing: QuotedListing = {
  id: 'listing-1',
  hostId: host.value,
  city: 'Porto',
  status: 'published',
  capacity: 4,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  currency: 'EUR',
  cancellationPolicy: 'flexible',
  minNights: 1,
  maxNights: 30,
  touristTax: 200,
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: {
    checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  },
};
const stay = QuoteStay.create({ checkIn: '2027-03-01', checkOut: '2027-03-04', guests: 2 }).data!;
const prices = [{ label: 'Nights', for: 'host' as const, amount: 30000 }];
const nightlyPrices = [
  { date: '2027-03-01', price: 10000 },
  { date: '2027-03-02', price: 10000 },
  { date: '2027-03-03', price: 10000 },
];
const at = new Date('2027-02-01T10:00:00Z');

describe('the price of a stay, read by anyone', () => {
  it('carries the lines a quote would, and the same total', () => {
    const price = priceStay({
      listing,
      stay,
      nightsFree: true,
      prices,
      nightlyPrices,
      touristTax: 1200,
      cardFee: null,
      at,
    });
    const quote = Quote.create({
      listing,
      traveller: Id.generate(),
      stay,
      nightsFree: true,
      prices,
      nightlyPrices,
      touristTax: 1200,
      ttlSeconds: 1800,
      at,
    });

    expect(price.isSuccess()).toBe(true);
    expect(price.data!.lines).toEqual(quote.data!.lines);
    expect(price.data!.total).toBe(quote.data!.toSnapshot().lines.reduce((sum, line) => sum + line.amount, 0));
    expect(price.data!).toMatchObject({
      listingId: 'listing-1',
      nights: 3,
      currency: 'EUR',
      code: null,
      at: at.toISOString(),
    });
  });

  it('adds the card fee on the other lines’ total where the country passes it on, and not otherwise', () => {
    const withFee = priceStay({
      listing,
      stay,
      nightsFree: true,
      prices,
      nightlyPrices,
      touristTax: 1200,
      cardFee: 497,
      at,
    }).data!;
    const without = priceStay({
      listing,
      stay,
      nightsFree: true,
      prices,
      nightlyPrices,
      touristTax: 1200,
      cardFee: null,
      at,
    }).data!;

    expect(withFee.lines.find(line => line.label === CARD_FEE_LABEL)).toEqual({
      label: CARD_FEE_LABEL,
      for: 'external',
      amount: 497,
    });
    expect(withFee.total).toBe(totalOf(without.lines) + 497);
    expect(without.lines.some(line => line.label === CARD_FEE_LABEL)).toBe(false);
  });

  it('refuses what a quote refuses, by the rule’s name, except the traveller’s own rule', () => {
    const unpublished = priceStay({
      listing: { ...listing, status: 'draft' },
      stay,
      nightsFree: true,
      prices,
      nightlyPrices,
      cardFee: null,
      at,
    });
    expect(unpublished.isFailure() && unpublished.error.type).toBe('ListingNotPublished');

    const taken = priceStay({ listing, stay, nightsFree: false, prices, nightlyPrices, cardFee: null, at });
    expect(taken.isFailure() && taken.error.type).toBe('NightNotBookable');

    const crowd = QuoteStay.create({ checkIn: '2027-03-01', checkOut: '2027-03-04', guests: 5 }).data!;
    const tooMany = priceStay({ listing, stay: crowd, nightsFree: true, prices, nightlyPrices, cardFee: null, at });
    expect(tooMany.isFailure() && tooMany.error.type).toBe('TooManyGuests');

    // The host reads the price of their own listing like anyone: the rule that keeps a host from quoting it needs a traveller.
    const hostQuote = Quote.create({
      listing,
      traveller: host,
      stay,
      nightsFree: true,
      prices,
      nightlyPrices,
      ttlSeconds: 1,
      at,
    });
    expect(hostQuote.isFailure() && hostQuote.error.type).toBe('HostCannotQuoteOwnListing');
    expect(priceStay({ listing, stay, nightsFree: true, prices, nightlyPrices, cardFee: null, at }).isSuccess()).toBe(
      true,
    );
  });
});
