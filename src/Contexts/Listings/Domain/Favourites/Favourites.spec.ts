import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';
import { ListingNotSaveable } from '@Contexts/Listings/Domain/Favourites/FavouritesExceptions';
import {
  ListingFavouritedEvent,
  ListingUnfavouritedEvent,
} from '@Contexts/Listings/Domain/Favourites/Events/FavouriteEvents';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

const AT = '2026-11-01T10:00:00.000Z';
const published = { id: 'loft', status: ListingStatus.PUBLISHED };

describe('Favourites', () => {
  it('has nothing saved until a traveller saves a listing', () => {
    expect(Favourites.create({ travellerId: 'ana' }).saved).toEqual([]);
  });

  it('saves a published listing with the moment it was saved, and records it', () => {
    const favourites = Favourites.create({ travellerId: 'ana' });

    expect(favourites.favourite({ listing: published, at: AT }).isSuccess()).toBe(true);

    expect(favourites.saved).toEqual([{ listingId: 'loft', savedAt: AT }]);
    const events = favourites.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(ListingFavouritedEvent);
  });

  it.each([ListingStatus.DRAFT, ListingStatus.SUSPENDED, ListingStatus.ARCHIVED])(
    'refuses a listing that is %s, and records nothing',
    status => {
      const favourites = Favourites.create({ travellerId: 'ana' });

      const result = favourites.favourite({ listing: { id: 'loft', status }, at: AT });

      expect(result.isFailure()).toBe(true);
      expect(result.error).toBeInstanceOf(ListingNotSaveable);
      expect(favourites.saved).toEqual([]);
      expect(favourites.pullDomainEvents()).toEqual([]);
    },
  );

  it('keeps a listing saved once, and changes nothing when it is saved again', () => {
    const favourites = Favourites.create({ travellerId: 'ana' });
    favourites.favourite({ listing: published, at: AT });
    favourites.pullDomainEvents();

    expect(favourites.favourite({ listing: published, at: '2026-11-02T10:00:00.000Z' }).isSuccess()).toBe(true);

    expect(favourites.saved).toEqual([{ listingId: 'loft', savedAt: AT }]);
    expect(favourites.pullDomainEvents()).toEqual([]);
  });

  it('answers a listing already saved as saved, whatever its state now, and keeps it', () => {
    const favourites = Favourites.create({ travellerId: 'ana' });
    favourites.favourite({ listing: published, at: AT });

    const result = favourites.favourite({ listing: { id: 'loft', status: ListingStatus.SUSPENDED }, at: AT });

    expect(result.isSuccess()).toBe(true);
    expect(favourites.holds('loft')).toBe(true);
  });

  it('removes a saved listing and records it, and changes nothing for one not saved', () => {
    const favourites = Favourites.create({ travellerId: 'ana' });
    favourites.favourite({ listing: published, at: AT });
    favourites.pullDomainEvents();

    favourites.unfavourite({ listingId: 'loft' });
    expect(favourites.saved).toEqual([]);
    expect(favourites.pullDomainEvents()[0]).toBeInstanceOf(ListingUnfavouritedEvent);

    favourites.unfavourite({ listingId: 'loft' });
    expect(favourites.pullDomainEvents()).toEqual([]);
  });

  it('keeps the listings in the order they were saved', () => {
    const favourites = Favourites.create({ travellerId: 'ana' });
    favourites.favourite({ listing: published, at: AT });
    favourites.favourite({ listing: { id: 'cabin', status: ListingStatus.PUBLISHED }, at: AT });

    expect(favourites.saved.map(saved => saved.listingId)).toEqual(['loft', 'cabin']);
  });

  it('rebuilds from storage and records nothing', () => {
    const favourites = Favourites.fromSnapshot({
      id: 'f1',
      travellerId: 'ana',
      saved: [{ listingId: 'loft', savedAt: AT }],
      version: 3,
    });

    expect(favourites.saved).toEqual([{ listingId: 'loft', savedAt: AT }]);
    expect(favourites.version).toBe(3);
    expect(favourites.pullDomainEvents()).toEqual([]);
  });
});
