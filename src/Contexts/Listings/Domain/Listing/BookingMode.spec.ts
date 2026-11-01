import { BookingMode } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';

const description = () => {
  const made = ListingDescription.from({
    title: 'A place',
    city: 'Lisbon',
    capacity: 4,
    nightlyPrice: 10000,
    cleaningFee: 2500,
    cancellationPolicy: 'moderate',
  });
  if (made.isFailure()) throw made.error;
  return made.data;
};

describe('BookingMode', () => {
  it('is instant or request, and nothing else', () => {
    for (const raw of ['instant', 'request']) {
      const accepted = BookingMode.from(raw);
      expect(accepted.isSuccess() ? accepted.data.mode : undefined).toBe(raw);
    }

    for (const raw of ['Request', 'manual', '']) {
      const refused = BookingMode.from(raw);
      expect(refused.isFailure() ? refused.error.type : undefined).toBe('BookingModeInvalid');
    }
  });

  it('is instant for a new listing until its host sets it, and a host sets it at any time until archived', () => {
    const listing = Listing.create({ hostId: 'host-1', description: description() });
    expect(listing.toSnapshot().bookingMode).toBe('instant');

    const requested = BookingMode.from('request');
    if (requested.isFailure()) throw requested.error;
    expect(listing.setBookingMode(requested.data).isSuccess()).toBe(true);
    expect(listing.toSnapshot().bookingMode).toBe('request');
    expect(listing.pullDomainEvents().map(event => event.payload)).toEqual(
      expect.arrayContaining([expect.objectContaining({ listingId: listing.id.value, mode: 'request' })]),
    );

    listing.archive();
    expect(listing.setBookingMode(BookingMode.instant()).isFailure()).toBe(true);
  });

  it('rebuilds a listing whose stored mode is not one of the two, by throwing', () => {
    const snapshot = Listing.create({ hostId: 'host-1', description: description() }).toSnapshot();

    expect(() => Listing.fromSnapshot({ ...snapshot, bookingMode: 'manual' })).toThrow();
  });
});
