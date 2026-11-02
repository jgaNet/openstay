import { Id } from '@Architecture/Domain';

import { BookingMode } from './BookingMode';
import { InvalidBookingMode, ListingIsArchived, NotYourListing } from './ListingExceptions';
import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';

const host = new Id('host-1');
const description = ListingDescription.create({
  title: 'A place',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'flexible',
}).data as ListingDescription;

describe('A booking mode', () => {
  it('is instant or request, and no other value', () => {
    expect((BookingMode.create('instant').data as BookingMode).name).toBe('instant');
    expect((BookingMode.create('request').data as BookingMode).name).toBe('request');
    expect(BookingMode.create('Request').error).toBeInstanceOf(InvalidBookingMode);
    expect(BookingMode.create(undefined).error).toBeInstanceOf(InvalidBookingMode);
  });

  it('is instant until the host sets one', () => {
    expect(Listing.create({ hostId: host, description }).toSnapshot().bookingMode).toBe('instant');
  });

  it('is set by the host at any time until the listing is archived, and recorded', () => {
    const listing = Listing.create({ hostId: host, description });
    listing.pullDomainEvents();

    const requested = BookingMode.create('request').data as BookingMode;
    expect(listing.setBookingMode({ id: host, managesOrganisation: false }, requested).isSuccess()).toBe(true);
    expect(listing.toSnapshot().bookingMode).toBe('request');
    expect(listing.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingModeSetEvent']);

    expect(
      listing.setBookingMode({ id: new Id('someone'), managesOrganisation: false }, requested).error,
    ).toBeInstanceOf(NotYourListing);

    listing.archive({ id: host, managesOrganisation: false });
    expect(listing.setBookingMode({ id: host, managesOrganisation: false }, BookingMode.unset()).error).toBeInstanceOf(
      ListingIsArchived,
    );
  });
});
