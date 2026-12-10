import { Id } from '@Architecture/Domain';

import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

import { Favourites } from './Favourites';

const traveller = new Id('traveller-1');

describe('Favourites', () => {
  it('saves a published listing and records that it did', () => {
    const list = Favourites.forTraveller(traveller);

    const changed = list.favourite({ at: new Date(), listingId: 'listing-1', status: ListingStatus.PUBLISHED });

    expect(changed.isSuccess() && changed.data).toBe(true);
    expect(list.pullDomainEvents().map(event => event.name)).toEqual(['ListingFavouritedEvent']);
  });

  it.each([ListingStatus.DRAFT, ListingStatus.SUSPENDED, ListingStatus.ARCHIVED])(
    'refuses to save a listing that is %s',
    status => {
      const list = Favourites.forTraveller(traveller);

      const changed = list.favourite({ at: new Date(), listingId: 'listing-1', status });

      expect(changed.isFailure()).toBe(true);
      expect(list.pullDomainEvents()).toEqual([]);
      expect(list.toSnapshot().listings).toEqual([]);
    },
  );

  it('changes nothing when a listing already saved is saved again', () => {
    const list = Favourites.forTraveller(traveller);
    list.favourite({ at: new Date(), listingId: 'listing-1', status: ListingStatus.PUBLISHED });
    list.pullDomainEvents();

    const changed = list.favourite({ at: new Date(), listingId: 'listing-1', status: ListingStatus.PUBLISHED });

    expect(changed.isSuccess() && changed.data).toBe(false);
    expect(list.pullDomainEvents()).toEqual([]);
    expect(list.toSnapshot().listings.map(each => each.listingId)).toEqual(['listing-1']);
  });

  it('removes a saved listing and records that it did, and changes nothing for one not saved', () => {
    const list = Favourites.forTraveller(traveller);
    list.favourite({ at: new Date(), listingId: 'listing-1', status: ListingStatus.PUBLISHED });
    list.pullDomainEvents();

    expect(list.unfavourite('listing-2')).toBe(false);
    expect(list.unfavourite('listing-1')).toBe(true);

    expect(list.pullDomainEvents().map(event => event.name)).toEqual(['ListingUnfavouritedEvent']);
    expect(list.toSnapshot().listings).toEqual([]);
  });

  it('keeps the listings in the order they were saved, a removed one saved again last', () => {
    const list = Favourites.forTraveller(traveller);
    list.favourite({ at: new Date(), listingId: 'a', status: ListingStatus.PUBLISHED });
    list.favourite({ at: new Date(), listingId: 'b', status: ListingStatus.PUBLISHED });
    list.unfavourite('a');
    list.favourite({ at: new Date(), listingId: 'a', status: ListingStatus.PUBLISHED });

    expect(list.toSnapshot().listings.map(each => each.listingId)).toEqual(['b', 'a']);
  });

  it('is rebuilt from storage without recording anything, and refuses corrupted storage by throwing', () => {
    const list = Favourites.fromSnapshot({
      id: 'list-1',
      travellerId: 'traveller-1',
      listings: [{ listingId: 'a', savedAt: '2026-11-01T10:00:00.000Z' }],
      version: 3,
    });

    expect(list.version).toBe(3);
    expect(list.pullDomainEvents()).toEqual([]);
    expect(() =>
      Favourites.fromSnapshot({
        id: 'list-1',
        travellerId: 'traveller-1',
        listings: [
          { listingId: 'a', savedAt: '2026-11-01T10:00:00.000Z' },
          { listingId: 'a', savedAt: '2026-11-01T11:00:00.000Z' },
        ],
        version: 1,
      }),
    ).toThrow();
  });
});
