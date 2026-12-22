import { JourneyConstraintsValue } from './DTOs';
import { bookingKeyOf, JourneyFacts, standingOf } from './JourneyGuidance';
import { JourneyListing, JourneyQuote, JourneyView } from './ReadModels';

/**
 * Where a journey stands and its one next step (ADR 195, storm book-accommodation-journey), derived at each reading from what it keeps
 * and what Listings and Booking say now: ask for a missing constraint, search, quote, ask the approval of BookStay under the journey's
 * key, follow the booking found by it; nothing once abandoned.
 */
const NOW = new Date('2027-06-02T10:00:00.000Z');
const CONSTRAINTS: JourneyConstraintsValue = {
  place: { label: 'Biarritz', latitude: null, longitude: null },
  dates: { checkIn: '2027-07-10', checkOut: '2027-07-13' },
  party: { adults: 2, children: 1 },
  budget: null,
};
const journey = (changes: Partial<JourneyView> = {}): JourneyView => ({
  id: 'journey-1',
  kind: 'BookAccommodation',
  revision: 1,
  status: 'open',
  constraints: CONSTRAINTS,
  listingId: null,
  quote: null,
  startedAt: '2027-06-01T10:00:00.000Z',
  changedAt: '2027-06-01T10:00:00.000Z',
  ...changes,
});
const LISTING: JourneyListing = {
  id: 'listing-1',
  title: 'A house',
  city: 'Biarritz',
  capacity: 4,
  instantBooking: true,
};
const QUOTE: JourneyQuote = {
  id: 'quote-1',
  listingId: 'listing-1',
  checkIn: '2027-07-10',
  checkOut: '2027-07-13',
  guests: 3,
  children: 1,
  total: 45000,
  currency: 'EUR',
  validUntil: '2027-06-02T10:30:00.000Z',
  digest: 'digest-1',
};
const read = (facts: Partial<JourneyFacts>) =>
  standingOf({ journey: journey(), listing: null, quote: null, booking: null, now: NOW, ...facts });
const chosen = journey({ listingId: 'listing-1' });
const quoted = journey({ listingId: 'listing-1', quote: { id: 'quote-1', revision: 1 } });

describe('A journey’s standing and next step', () => {
  it('asks for what is missing, and what a budget bounds until the person said it', () => {
    const standing = read({
      journey: journey({
        constraints: {
          ...CONSTRAINTS,
          place: null,
          dates: null,
          budget: { amount: 15000, currency: 'EUR', basis: null, feesIncluded: null },
        },
      }),
    });
    expect(standing.phase).toBe('gathering');
    expect(standing.nextSteps).toEqual([
      expect.objectContaining({
        kind: 'ask',
        operation: null,
        arguments: null,
        ask: ['place', 'dates', 'budgetBasis'],
      }),
    ]);
  });

  it('proposes a search with the constraints when no listing is chosen', () => {
    const standing = read({
      journey: journey({
        constraints: { ...CONSTRAINTS, budget: { amount: 15000, currency: 'EUR', basis: 'night', feesIncluded: true } },
      }),
    });
    expect(standing).toMatchObject({ phase: 'choosing', listing: null, quote: null, booking: null });
    expect(standing.nextSteps).toEqual([
      expect.objectContaining({
        kind: 'call',
        operation: 'SearchListings',
        arguments: {
          city: 'Biarritz',
          checkIn: '2027-07-10',
          checkOut: '2027-07-13',
          guests: '3',
          maxPrice: '15000',
          currency: 'EUR',
        },
      }),
    ]);
  });

  it('proposes a new search when the listing chosen is no longer offered', () => {
    const standing = read({ journey: chosen, listing: null });
    expect(standing.listing).toEqual({
      id: 'listing-1',
      available: false,
      title: null,
      city: null,
      capacity: null,
      instantBooking: null,
    });
    expect(standing.nextSteps[0]).toMatchObject({ operation: 'SearchListings' });
  });

  it('proposes a quote for the listing chosen, the dates and the party', () => {
    const standing = read({ journey: chosen, listing: LISTING });
    expect(standing.phase).toBe('quoting');
    expect(standing.listing).toEqual({ ...LISTING, available: true });
    expect(standing.nextSteps).toEqual([
      expect.objectContaining({
        operation: 'QuoteStay',
        arguments: { listingId: 'listing-1', checkIn: '2027-07-10', checkOut: '2027-07-13', guests: 3, children: 1 },
      }),
    ]);
  });

  it('shows a quote noted at an earlier revision as not current, and proposes a new one', () => {
    const standing = read({
      journey: journey({ revision: 2, listingId: 'listing-1', quote: { id: 'quote-1', revision: 1 } }),
      listing: LISTING,
      quote: QUOTE,
    });
    expect(standing.quote).toMatchObject({ id: 'quote-1', notedAtRevision: 1, current: false, expired: false });
    expect(standing.nextSteps[0]).toMatchObject({ operation: 'QuoteStay' });
  });

  it('shows a quote past its validUntil on the clock given as expired, and proposes a new one', () => {
    const standing = read({
      journey: quoted,
      listing: LISTING,
      quote: QUOTE,
      now: new Date('2027-06-02T10:30:00.000Z'),
    });
    expect(standing.quote).toMatchObject({ current: true, expired: true });
    expect(standing.phase).toBe('quoting');
  });

  it('proposes the approval of BookStay on a current quote, under the journey’s key at its revision', () => {
    const standing = read({ journey: quoted, listing: LISTING, quote: QUOTE });
    expect(standing.phase).toBe('approving');
    expect(standing.bookingKey).toBe('journey:journey-1:1');
    expect(standing.nextSteps).toEqual([
      expect.objectContaining({
        kind: 'call',
        operation: 'RequestApproval',
        arguments: {
          operation: 'BookStay',
          intentionId: 'quote-1',
          digest: 'digest-1',
          expiresAt: '2027-06-02T10:30:00.000Z',
          arguments: { idempotencyKey: bookingKeyOf('journey-1', 1) },
        },
      }),
    ]);
  });

  it('follows the booking found by its key: its payment once confirmed, its answer while requested', () => {
    const confirmed = read({
      journey: quoted,
      listing: LISTING,
      quote: QUOTE,
      booking: { id: 'booking-1', status: 'confirmed', revision: 1 },
    });
    expect(confirmed.phase).toBe('booked');
    expect(confirmed.nextSteps[0]).toMatchObject({
      operation: 'GetBookingPayment',
      arguments: { bookingId: 'booking-1' },
    });

    const requested = read({ journey: quoted, booking: { id: 'booking-1', status: 'requested', revision: 1 } });
    expect(requested.nextSteps[0]).toMatchObject({ operation: 'GetBooking', arguments: { bookingId: 'booking-1' } });
  });

  it('never proposes a second booking once one was made at an earlier revision: the person decides', () => {
    const standing = read({
      journey: journey({ revision: 2, listingId: 'listing-1' }),
      booking: { id: 'booking-1', status: 'confirmed', revision: 1 },
    });
    expect(standing.phase).toBe('booked');
    expect(standing.nextSteps).toEqual([expect.objectContaining({ kind: 'ask', operation: null })]);
  });

  it('proposes nothing once abandoned', () => {
    const standing = read({ journey: journey({ status: 'abandoned' }) });
    expect(standing).toMatchObject({ phase: 'abandoned', nextSteps: [] });
  });
});
