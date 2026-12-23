import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { BookStayCommandEvent } from './BookStayCommandEvent';
import { BookStayCommandHandler } from './BookStayCommandHandler';

/**
 * Where a booking came from (the direct-channel storm), decided once in the handler for every way in: as the site or the widget
 * says it, a link's when it says nothing, refused by name outside the list, and the assistant's whenever a client acting for the
 * traveller books, whatever it says.
 */
const now = new Date('2027-03-01T10:10:00Z');
const listing: QuotedListing = {
  id: 'listing-1',
  hostId: 'host-1',
  city: 'Lisbon',
  status: 'published',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
  minNights: 1,
  maxNights: 30,
  touristTax: 0,
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: {
    checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  },
};

function handler(bookingMode: 'instant' | 'request' = 'instant', keyed = false, closed: string[] = []) {
  const quote = Quote.create({
    listing,
    traveller: new Id('traveller-1'),
    stay: QuoteStay.create({ checkIn: '2027-03-02', checkOut: '2027-03-05', guests: 2 }).data as QuoteStay,
    nightsFree: true,
    prices: [{ label: 'Nights', for: 'host', amount: 30000 }],
    nightlyPrices: [{ date: '2027-03-02', price: 30000 }],
    ttlSeconds: 1800,
    at: new Date('2027-03-01T10:00:00Z'),
  }).data as Quote;
  const saved: Booking[] = [];
  const ok = async () => Result.ok();
  const instance = new BookStayCommandHandler(
    { findById: async () => ({ ...listing, bookingMode, free: false, freeCardRequired: false }) } as never,
    { findById: async () => quote } as never,
    { findByListing: async () => null, save: ok } as never,
    {
      // Kept by key, as the store's unique key keeps them, when the test asks for it.
      findByTravellerAndKey: async (_traveller: string, key: string) =>
        (keyed && saved.find(booking => booking.toSnapshot().idempotencyKey === key)) || null,
      save: async (booking: Booking) => (saved.push(booking), Result.ok()),
    } as never,
    { findRunningByTravellerAndListing: async () => [], save: ok } as never,
    86400,
    3600,
    {} as never,
    { isSuspended: async () => false } as never,
    { isDemo: async () => false } as never,
    { findNightCap: async () => null } as never,
    () => now,
    { of: async () => ({ current: null, accepted: null }) } as never,
    {} as never,
    { hasVerifiedCard: async () => false } as never,
    { testersAmong: async () => new Set() } as never,
    { areOpen: async (ids: string[]) => ids.every(id => !closed.includes(id)) } as never,
  );
  return { instance, saved };
}

const context = (clientId?: string) =>
  ({
    auth: { subjectId: 'traveller-1', role: Role.USER, ...(clientId ? { clientId } : {}) },
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;

const book = (instance: BookStayCommandHandler, source: string | undefined, clientId?: string) =>
  instance.execute(
    BookStayCommandEvent.set({ quoteId: 'quote-1', ...(source === undefined ? {} : { source }) }),
    context(clientId),
  );

const refusal = (result: IResult<unknown>) => (result.isFailure() ? result.error.type : 'none');

describe('BookStayCommandHandler: where a booking came from (the direct-channel storm)', () => {
  it.each(['hostPage', 'widget', 'search', 'link'])('keeps %s with the booking', async source => {
    const { instance, saved } = handler();
    expect((await book(instance, source)).isSuccess()).toBe(true);
    expect(saved.map(booking => booking.source)).toEqual([source]);
  });

  it('keeps a booking that says nothing as a link’s', async () => {
    const { instance, saved } = handler();
    await book(instance, undefined);
    expect(saved[0].source).toBe('link');
  });

  it('refuses a value outside the list as UnknownBookingSource, and books nothing', async () => {
    const { instance, saved } = handler();
    expect(refusal(await book(instance, 'facebook'))).toBe('UnknownBookingSource');
    expect(refusal(await book(instance, 'assistant'))).toBe('UnknownBookingSource');
    expect(saved).toEqual([]);
  });

  it('books as the assistant’s whatever the call says, when a client acting for the traveller books', async () => {
    for (const said of [undefined, 'hostPage', 'facebook']) {
      const { instance, saved } = handler();
      expect((await book(instance, said, 'client-1')).isSuccess()).toBe(true);
      expect(saved[0].source).toBe('assistant');
    }
  });

  it('keeps it with a request as well, which waits for its host as before', async () => {
    const { instance, saved } = handler('request');
    await book(instance, 'widget');
    expect(saved[0].source).toBe('widget');
    expect(saved[0].toSnapshot().status).toBe('requested');
  });
});

describe('BookStayCommandHandler: a stay is booked for open accounts only (ADR 224)', () => {
  it.each([
    ['traveller-1', 'its traveller'],
    ['host-1', 'its host'],
  ])('refuses a stay whose account %s (%s) is closed as AccountIsClosed, and books nothing', async closed => {
    const { instance, saved } = handler('instant', false, [closed]);
    expect(refusal(await book(instance, undefined))).toBe('AccountIsClosed');
    expect(saved).toEqual([]);
  });
});

describe('BookStayCommandHandler: a quote is booked once (the benchmark’s pilot, scenario B10)', () => {
  it('answers the booking the quote made when it is asked for again without a key, and books nothing more', async () => {
    const { instance, saved } = handler('instant', true);
    const first = await book(instance, undefined, 'client-1');
    const again = await book(instance, undefined, 'client-1');
    expect(first.isSuccess() && again.isSuccess()).toBe(true);
    expect(again.isSuccess() && again.data).toEqual(first.isSuccess() && first.data);
    expect(saved).toHaveLength(1);
    expect(saved[0].toSnapshot().idempotencyKey).toBe('quote:quote-1');
  });

  it('keeps a key the caller sends as sent', async () => {
    const { instance, saved } = handler('instant', true);
    await instance.execute(BookStayCommandEvent.set({ quoteId: 'quote-1', idempotencyKey: 'mine-1' }), context());
    expect(saved[0].toSnapshot().idempotencyKey).toBe('mine-1');
  });
});
