import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing } from './Quote';
import { QuoteStay } from './QuoteStay';
import { CheckInDayNotAllowed, CheckOutDayNotAllowed, NoticeTooShort, StartsTooFarAhead } from './QuoteExceptions';
import { nightsFrom } from '@Contexts/Booking/Domain/Night';

const at = new Date('2027-03-01T10:00:00Z');
const traveller = new Id('traveller-1');

/** The price of each night of 2027, where the stays of these specs fall, at the listing's nightly price. */
const nightlyPrices = nightsFrom(new Date('2027-01-01T00:00:00Z'), 365).map(date => ({ date, nightlyPrice: 10000 }));
const listing: QuotedListing = {
  id: 'listing-1',
  hostId: 'host-1',
  city: 'Lisbon',
  status: 'published',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'flexible',
  minNights: 1,
  maxNights: 30,
  touristTax: 500,
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  discounts: { weeklyPercent: 0, monthlyPercent: 0 },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: {
    checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  },
  nightlyPrices,
};

const stay = (checkIn = '2027-03-02', checkOut = '2027-03-05', guests = 2): QuoteStay =>
  QuoteStay.create({ checkIn, checkOut, guests }).data as QuoteStay;

function give(
  overrides: Partial<QuotedListing> = {},
  options: { stay?: QuoteStay; nightsFree?: boolean; by?: Id } = {},
) {
  return Quote.create({
    listing: { ...listing, ...overrides },
    traveller: options.by ?? traveller,
    stay: options.stay ?? stay(),
    nightsFree: options.nightsFree ?? true,
    ttlSeconds: 1800,
    at,
  });
}

describe('Quote', () => {
  it('names every euro in a line, the platform share at zero, and the total is the sum of the lines', () => {
    const quote = give().data as Quote;

    expect(quote.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 30000 },
      { label: 'Cleaning fee', for: 'host', amount: 2000 },
      { label: 'Tourist tax', for: 'external', amount: 3000 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(quote.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(35000);
    expect(quote.cancellationPolicy).toBe('flexible');
  });

  it('names the nights line as the sum of each night of the stay at its own price', () => {
    const priced = give({
      nightlyPrices: [
        { date: '2027-03-02', nightlyPrice: 10000 },
        { date: '2027-03-03', nightlyPrice: 15000 },
        { date: '2027-03-04', nightlyPrice: 20000 },
      ],
    }).data as Quote;

    expect(priced.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 45000 });
  });

  it('is refused to be given from terms that do not price one of its nights', () => {
    expect(() => give({ nightlyPrices: [{ date: '2027-03-02', nightlyPrice: 10000 }] })).toThrow(/2027-03-03/);
  });

  it('is valid for its validity from the moment it is given, and records that it was given', () => {
    const quote = give().data as Quote;

    expect(quote.validUntil.toISOString()).toBe('2027-03-01T10:30:00.000Z');
    expect(quote.pullDomainEvents().map(event => event.name)).toEqual(['StayQuotedEvent']);
  });

  it('gives a tourist tax line of 0 for a listing with no tax declared', () => {
    const quote = give({ touristTax: 0 }).data as Quote;
    expect(quote.lines.find(line => line.label === 'Tourist tax')?.amount).toBe(0);
  });

  it('is rebuilt from its snapshot with the lines it was given, and records nothing', () => {
    const quote = give().data as Quote;
    const rebuilt = Quote.fromSnapshot(quote.toSnapshot());

    expect(rebuilt.lines).toEqual(quote.lines);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });

  it('refuses a listing that is not published', () => {
    const result = give({ status: 'draft' });
    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe('ListingNotPublished');
  });

  it("refuses the host's own listing", () => {
    const result = give({}, { by: new Id('host-1') });
    if (result.isFailure()) expect(result.error.type).toBe('HostCannotQuoteOwnListing');
    expect(result.isFailure()).toBe(true);
  });

  it('refuses more guests than the listing takes', () => {
    const result = give({}, { stay: stay('2027-03-02', '2027-03-05', 3) });
    if (result.isFailure()) expect(result.error.type).toBe('TooManyGuests');
    expect(result.isFailure()).toBe(true);
  });

  it('refuses a check-in before today, and takes a check-in today', () => {
    const yesterday = give({}, { stay: stay('2027-02-28', '2027-03-02') });
    if (yesterday.isFailure()) expect(yesterday.error.type).toBe('CheckInInThePast');
    expect(yesterday.isFailure()).toBe(true);

    expect(give({}, { stay: stay('2027-03-01', '2027-03-03') }).isSuccess()).toBe(true);
  });

  it('refuses a stay shorter or longer than the listing takes', () => {
    const short = give({ minNights: 3 }, { stay: stay('2027-03-02', '2027-03-04') });
    if (short.isFailure()) expect(short.error.type).toBe('StayShorterThanListingTakes');
    expect(short.isFailure()).toBe(true);

    const long = give({ maxNights: 2 }, { stay: stay('2027-03-02', '2027-03-05') });
    if (long.isFailure()) expect(long.error.type).toBe('StayLongerThanListingTakes');
    expect(long.isFailure()).toBe(true);
  });

  it('refuses a stay with a night that cannot be booked', () => {
    const result = give({}, { nightsFree: false });
    if (result.isFailure()) expect(result.error.type).toBe('NightNotBookable');
    expect(result.isFailure()).toBe(true);
  });
});

describe('QuoteStay', () => {
  it('refuses a stay that has no night, a day that is not a day, and no guest', () => {
    const noNight = QuoteStay.create({ checkIn: '2027-03-02', checkOut: '2027-03-02', guests: 1 });
    if (noNight.isFailure()) expect(noNight.error.type).toBe('NoNight');
    expect(noNight.isFailure()).toBe(true);

    const badDay = QuoteStay.create({ checkIn: '2027-02-30', checkOut: '2027-03-02', guests: 1 });
    if (badDay.isFailure()) expect(badDay.error.type).toBe('InvalidDate');
    expect(badDay.isFailure()).toBe(true);

    const noGuest = QuoteStay.create({ checkIn: '2027-03-02', checkOut: '2027-03-03', guests: 0 });
    if (noGuest.isFailure()) expect(noGuest.error.type).toBe('InvalidGuests');
    expect(noGuest.isFailure()).toBe(true);
  });

  it('counts its nights, from the check-in up to the check-out', () => {
    expect(stay('2027-03-02', '2027-03-05').nights).toBe(3);
    expect(stay('2027-03-02', '2027-03-05').nightList).toEqual(['2027-03-02', '2027-03-03', '2027-03-04']);
  });
});

describe('Quote discounts', () => {
  const sevenNights = stay('2027-03-02', '2027-03-09');
  const twentyEightNights = stay('2027-03-02', '2027-03-30');
  const discounted = { weeklyPercent: 10, monthlyPercent: 20 };

  it('adds the discount that applies as a named line for the host, after the nights, and the total is the sum', () => {
    const quote = give({ discounts: discounted }, { stay: sevenNights }).data as Quote;

    expect(quote.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 70000 },
      { label: 'Weekly discount', for: 'host', amount: -7000 },
      { label: 'Cleaning fee', for: 'host', amount: 2000 },
      { label: 'Tourist tax', for: 'external', amount: 2 * 7 * 500 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(quote.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(70000 - 7000 + 2000 + 7000);
  });

  it('applies the monthly discount to a 28-night stay, and leaves the cleaning fee and the tourist tax alone', () => {
    const quote = give({ discounts: discounted }, { stay: twentyEightNights }).data as Quote;

    expect(quote.lines[1]).toEqual({ label: 'Monthly discount', for: 'host', amount: -56000 });
    expect(quote.lines.find(line => line.label === 'Cleaning fee')?.amount).toBe(2000);
    expect(quote.lines.find(line => line.label === 'Tourist tax')?.amount).toBe(2 * 28 * 500);
  });

  it('has no discount line for a stay shorter than 7 nights', () => {
    const quote = give({ discounts: discounted }).data as Quote;

    expect(quote.lines.map(line => line.label)).toEqual(['Nights', 'Cleaning fee', 'Tourist tax', 'Platform share']);
  });
});

describe('Quote under the booking window of its listing', () => {
  it('refuses a stay with less notice than the window needs, or further ahead than it allows, and gives one inside it', () => {
    const tooSoon = give({ bookingWindow: { minNoticeDays: 2, maxAdvanceDays: 365 } });
    expect(tooSoon.error).toBeInstanceOf(NoticeTooShort);

    const tooFar = give({ bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 0 } });
    expect(tooFar.error).toBeInstanceOf(StartsTooFarAhead);

    expect(give({ bookingWindow: { minNoticeDays: 1, maxAdvanceDays: 1 } }).isFailure()).toBe(false);
  });
});

describe('Quote on the arrival days of its listing', () => {
  const saturdays = { checkInDays: ['saturday'], checkOutDays: ['saturday'] };

  it('gives a stay that starts and ends on the listing days, and refuses a check-in or a check-out on any other', () => {
    expect(give({ arrivalDays: saturdays }, { stay: stay('2027-03-06', '2027-03-13') }).isFailure()).toBe(false);

    const lateIn = give({ arrivalDays: saturdays }, { stay: stay('2027-03-08', '2027-03-13') });
    expect(lateIn.error).toBeInstanceOf(CheckInDayNotAllowed);

    const earlyOut = give({ arrivalDays: saturdays }, { stay: stay('2027-03-06', '2027-03-08') });
    expect(earlyOut.error).toBeInstanceOf(CheckOutDayNotAllowed);
  });
});
