import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';

describe('Favourites', () => {
  it('saves a listing once: a second save changes nothing and records nothing more', () => {
    const favourites = Favourites.create({ travellerId: 'traveller-1' });

    expect(favourites.saveListing('listing-1')).toBe(true);
    expect(favourites.saveListing('listing-1')).toBe(false);

    const events = favourites.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual({ travellerId: 'traveller-1', listingId: 'listing-1' });
  });

  it('removes a saved listing, and changes nothing when the listing is not saved', () => {
    const favourites = Favourites.create({ travellerId: 'traveller-1' });
    favourites.saveListing('listing-1');
    favourites.pullDomainEvents();

    expect(favourites.removeListing('listing-1')).toBe(true);
    expect(favourites.removeListing('listing-1')).toBe(false);
    expect(favourites.removeListing('never-saved')).toBe(false);

    expect(favourites.pullDomainEvents()).toHaveLength(1);
  });

  it('keeps the moment each listing was saved through a snapshot', () => {
    const at = new Date('2026-10-01T10:00:00.000Z');
    const favourites = Favourites.create({ travellerId: 'traveller-1' });
    favourites.saveListing('listing-1', at);

    const rebuilt = Favourites.fromSnapshot({ ...favourites.toSnapshot(), version: 1 });

    expect(rebuilt.toSnapshot().saved).toEqual([{ listingId: 'listing-1', savedAt: at.toISOString() }]);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
