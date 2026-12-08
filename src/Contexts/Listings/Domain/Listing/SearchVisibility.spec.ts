import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { ListingVisibilitySetEvent } from './ListingEvents';
import { ListingIsArchived, NotYourListing, UnknownVisibility } from './ListingExceptions';
import { ListingStatus } from './ListingStatus';
import { SearchVisibility } from './SearchVisibility';

const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const description = ListingDescription.create({
  title: 'Appartement du Vieux-Port',
  city: 'La Rochelle',
  capacity: 4,
  nightlyPrice: 9000,
  cleaningFee: 2000,
  cancellationPolicy: 'flexible',
}).data as ListingDescription;
const unlisted = SearchVisibility.create('unlisted').data as SearchVisibility;

describe('A listing’s visibility in the search (the unlisted-listing storm)', () => {
  it('is listed or unlisted, and no other value', () => {
    expect((SearchVisibility.create('listed').data as SearchVisibility).name).toBe('listed');
    expect(unlisted.name).toBe('unlisted');
    expect(SearchVisibility.create('Unlisted').error).toBeInstanceOf(UnknownVisibility);
    expect(SearchVisibility.create('private').error).toBeInstanceOf(UnknownVisibility);
    expect(SearchVisibility.create(undefined).error).toBeInstanceOf(UnknownVisibility);
  });

  it('is listed until its host chooses, and choosing the listed one is a choice, recorded once', () => {
    const listing = Listing.create({ hostId: host, description });
    listing.pullDomainEvents();
    expect(listing.toSnapshot().visibility).toBeNull();
    expect([listing.visibility.name, listing.visibilityChosen]).toEqual(['listed', false]);

    expect(listing.setVisibility(asHost, SearchVisibility.listed()).isSuccess()).toBe(true);
    expect(listing.setVisibility(asHost, SearchVisibility.listed()).isSuccess()).toBe(true);
    expect([listing.toSnapshot().visibility, listing.visibilityChosen]).toEqual(['listed', true]);
    expect(listing.pullDomainEvents()).toEqual([
      ListingVisibilitySetEvent.set({ listingId: listing._id.value, visibility: 'listed' }),
    ]);
  });

  it('is set by the host, recorded once, and the value it already has records nothing', () => {
    const listing = Listing.create({ hostId: host, description });
    listing.pullDomainEvents();

    expect(listing.setVisibility(asHost, unlisted).isSuccess()).toBe(true);
    expect(listing.setVisibility(asHost, unlisted).isSuccess()).toBe(true);
    expect(listing.toSnapshot().visibility).toBe('unlisted');
    expect(listing.pullDomainEvents()).toEqual([
      ListingVisibilitySetEvent.set({ listingId: listing._id.value, visibility: 'unlisted' }),
    ]);

    expect(listing.setVisibility(asHost, SearchVisibility.listed()).isSuccess()).toBe(true);
    expect(listing.toSnapshot().visibility).toBe('listed');
    expect(listing.pullDomainEvents()).toEqual([
      ListingVisibilitySetEvent.set({ listingId: listing._id.value, visibility: 'listed' }),
    ]);
  });

  it('changes nothing else: the state, the unit’s own search state and the terms stay as they are', () => {
    const listing = Listing.create({ hostId: host, description });
    const before = listing.toSnapshot();
    listing.setVisibility(asHost, unlisted);
    expect(listing.toSnapshot()).toEqual({ ...before, visibility: 'unlisted' });
    expect(listing.status).toBe(ListingStatus.DRAFT);
    expect(listing.unlisted).toBe(false);
  });

  it('is refused to anyone but the listing’s side, and once it is archived', () => {
    const listing = Listing.create({ hostId: host, description });
    expect(listing.setVisibility({ id: new Id('someone'), managesOrganisation: false }, unlisted).error).toBeInstanceOf(
      NotYourListing,
    );
    listing.archive(asHost);
    expect(listing.setVisibility(asHost, unlisted).error).toBeInstanceOf(ListingIsArchived);
  });

  it('keeps its visibility through its snapshot, and refuses a corrupted one', () => {
    const listing = Listing.create({ hostId: host, description });
    listing.setVisibility(asHost, unlisted);
    const again = Listing.fromSnapshot(listing.toSnapshot());
    expect(again.visibility.name).toBe('unlisted');
    expect(again.pullDomainEvents()).toEqual([]);
    expect(() => Listing.fromSnapshot({ ...listing.toSnapshot(), visibility: 'hidden' })).toThrow();
    expect(Listing.fromSnapshot({ ...listing.toSnapshot(), visibility: null }).visibilityChosen).toBe(false);
  });
});
