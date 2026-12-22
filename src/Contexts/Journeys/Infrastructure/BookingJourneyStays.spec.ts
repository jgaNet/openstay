import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IQuoteQueries } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';
import { QuoteView } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { BookingJourneyStays } from './BookingJourneyStays';

const quote = {
  id: 'quote-1',
  listingId: 'listing-1',
  travellerId: 'traveller-1',
  checkIn: '2027-07-10',
  checkOut: '2027-07-13',
  guests: 3,
  children: 1,
  nights: 3,
  lines: [],
  total: 45000,
  currency: 'EUR',
  validUntil: '2027-06-02T10:30:00.000Z',
  digest: 'digest-1',
} as unknown as QuoteView;
const booking = { id: 'booking-1', travellerId: 'traveller-1', status: 'confirmed' } as BookingView;

const adapter = new BookingJourneyStays(
  { findView: async (id: string) => (id === quote.id ? quote : null) } as unknown as IQuoteQueries,
  {
    findByTravellerAndKey: async (travellerId: string, key: string) =>
      travellerId === 'traveller-1' && (key === 'journey:j:1' || key === 'quote:quote-1') ? booking : null,
  } as unknown as IBookingQueries,
);

describe('BookingJourneyStays (Journeys asks Booking, ADR 195)', () => {
  it('answers the caller’s quote in the journey’s words, and none of another traveller’s', async () => {
    expect(await adapter.findQuote('quote-1', 'traveller-1')).toEqual({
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
    });
    expect(await adapter.findQuote('quote-1', 'traveller-2')).toBeNull();
    expect(await adapter.findQuote('missing', 'traveller-1')).toBeNull();
  });

  it('answers the booking the caller made with the key, its id and status, and none for another key', async () => {
    expect(await adapter.findBooking('traveller-1', 'journey:j:1')).toEqual({ id: 'booking-1', status: 'confirmed' });
    expect(await adapter.findBooking('traveller-1', 'journey:j:2')).toBeNull();
    expect(await adapter.findBooking('traveller-2', 'journey:j:1')).toBeNull();
  });

  it('answers the booking the caller made from a quote with no key, kept under the quote’s', async () => {
    expect(await adapter.findBookingOfQuote('traveller-1', 'quote-1')).toEqual({
      id: 'booking-1',
      status: 'confirmed',
    });
    expect(await adapter.findBookingOfQuote('traveller-1', 'quote-2')).toBeNull();
  });
});
