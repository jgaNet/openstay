import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { ListingDraftedEvent, ListingRelistedEvent, ListingUnlistedEvent } from './ListingEvents';

const description = ListingDescription.create({
  title: 'Double room',
  city: 'Porto',
  capacity: 2,
  nightlyPrice: 9000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
}).data as ListingDescription;

describe('Listing, as a unit of a room type (ADR 109)', () => {
  it('is drafted on the id another context announced, never a new one', () => {
    const listing = Listing.create({ id: new Id('unit-1'), hostId: new Id('owner-1'), description });
    expect(listing._id.value).toBe('unit-1');
    expect(listing.pullDomainEvents()).toEqual([ListingDraftedEvent.set({ listingId: 'unit-1', hostId: 'owner-1' })]);
    expect(Listing.create({ hostId: new Id('owner-1'), description })._id.value).not.toBe('unit-1');
  });

  it('is kept out of the search on its own and searched again, each once, nothing else of it changing', () => {
    const listing = Listing.create({ id: new Id('unit-1'), hostId: new Id('owner-1'), description });
    listing.pullDomainEvents();
    const before = listing.toSnapshot();
    expect(before.unlisted).toBe(false);

    expect(listing.unlist()).toBe(true);
    expect(listing.unlist()).toBe(false);
    expect(listing.toSnapshot()).toEqual({ ...before, unlisted: true });
    expect(listing.relist()).toBe(true);
    expect(listing.relist()).toBe(false);
    expect(listing.toSnapshot()).toEqual(before);
    expect(listing.pullDomainEvents()).toEqual([
      ListingUnlistedEvent.set({ listingId: 'unit-1' }),
      ListingRelistedEvent.set({ listingId: 'unit-1' }),
    ]);
  });

  it('keeps its search state through its snapshot, and refuses a corrupted one', () => {
    const listing = Listing.create({ id: new Id('unit-1'), hostId: new Id('owner-1'), description });
    listing.unlist();
    const again = Listing.fromSnapshot(listing.toSnapshot());
    expect(again.unlisted).toBe(true);
    expect(again.pullDomainEvents()).toEqual([]);
    expect(() =>
      Listing.fromSnapshot({ ...listing.toSnapshot(), unlisted: undefined as unknown as boolean }),
    ).toThrow();
  });
});
