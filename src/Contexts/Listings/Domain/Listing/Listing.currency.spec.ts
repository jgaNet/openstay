import { Id } from '@Architecture/Domain';
import { Currency } from '@SharedKernel/Domain/Money';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { ListingCurrencyIsCommitted, NotYourListing } from './ListingExceptions';

const description = ListingDescription.create({
  title: 'A machiya',
  city: 'Kyoto',
  capacity: 2,
  nightlyPrice: 100,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
}).data as ListingDescription;

const host = { id: new Id('host-1'), managesOrganisation: false };
const yen = Currency.create('JPY').data as Currency;

function drafted(currency?: Currency): Listing {
  const listing = Listing.create({ hostId: host.id, description, currency });
  listing.pullDomainEvents();
  return listing;
}

describe('Listing currency', () => {
  it('is the euro until set, and the currency it was drafted with otherwise', () => {
    expect(drafted().currency.code).toBe('EUR');
    expect(drafted(yen).currency.code).toBe('JPY');
  });

  it('is set by its host, and records it', () => {
    const listing = drafted();

    expect(listing.setCurrency(host, yen, false).isSuccess()).toBe(true);
    expect(listing.currency.code).toBe('JPY');
    expect(listing.pullDomainEvents().map(event => event.name)).toEqual(['ListingCurrencySetEvent']);
  });

  it('is refused once the listing has a booking or a quote still valid', () => {
    const listing = drafted();

    expect(listing.setCurrency(host, yen, true).error).toBeInstanceOf(ListingCurrencyIsCommitted);
    expect(listing.currency.code).toBe('EUR');
  });

  it('is refused to anyone but its host', () => {
    expect(drafted().setCurrency({ id: new Id('other'), managesOrganisation: false }, yen, false).error).toBeInstanceOf(
      NotYourListing,
    );
  });

  it('is kept from a snapshot, and a stored listing with an unknown one is corrupted', () => {
    const snapshot = drafted(yen).toSnapshot();

    expect(Listing.fromSnapshot(snapshot).currency.code).toBe('JPY');
    expect(() => Listing.fromSnapshot({ ...snapshot, currency: 'USD' })).toThrow();
  });
});
