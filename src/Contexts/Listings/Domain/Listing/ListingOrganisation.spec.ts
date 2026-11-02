import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingAlreadyInOrganisation, ListingIsArchived, NotYourListing } from './ListingExceptions';
import { ListingDescription } from './ListingDescription';
import { ListingMovedToOrganisationEvent } from './ListingEvents';

const description = ListingDescription.create({
  title: 'A flat by the harbour',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
}).data!;

describe('Listing: moving into an organisation', () => {
  it('belongs to no organisation until its host moves it, and records the move', () => {
    const host = Id.generate();
    const listing = Listing.create({ hostId: host, description });
    const organisation = Id.generate();

    expect(listing.organisationId).toBeNull();
    expect(listing.moveToOrganisation(host, organisation).isSuccess()).toBe(true);

    expect(listing.organisationId?.value).toBe(organisation.value);
    expect(listing.toSnapshot().organisationId).toBe(organisation.value);
    expect(listing.pullDomainEvents().at(-1)).toEqual(
      ListingMovedToOrganisationEvent.set({ listingId: listing._id.value, organisationId: organisation.value }),
    );
  });

  it('belongs to one organisation at most, and only its host moves it', () => {
    const host = Id.generate();
    const listing = Listing.create({ hostId: host, description });
    listing.moveToOrganisation(host, Id.generate());

    expect(listing.moveToOrganisation(host, Id.generate()).error).toBeInstanceOf(ListingAlreadyInOrganisation);
    expect(
      Listing.create({ hostId: host, description }).moveToOrganisation(Id.generate(), Id.generate()).error,
    ).toBeInstanceOf(NotYourListing);
  });

  it('refuses an archived listing', () => {
    const host = Id.generate();
    const listing = Listing.create({ hostId: host, description });
    listing.archive({ id: host, managesOrganisation: false });

    expect(listing.moveToOrganisation(host, Id.generate()).error).toBeInstanceOf(ListingIsArchived);
  });
});
