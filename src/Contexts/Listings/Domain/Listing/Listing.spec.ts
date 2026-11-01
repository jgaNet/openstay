import { Id } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import {
  CannotPublish,
  CannotSuspend,
  InvalidCapacity,
  InvalidCity,
  InvalidCleaningFee,
  InvalidTitle,
  ListingIsArchived,
  NightlyPriceTooLow,
  NotTheListingHost,
  UnknownCancellationPolicy,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import {
  ListingArchivedEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingPublishedEvent,
  ListingSuspendedEvent,
} from '@Contexts/Listings/Domain/Listing/Events/ListingEvents';

describe('Listing', () => {
  const host = Id.generate();
  const stranger = Id.generate();
  const description = {
    title: 'Loft by the canal',
    city: 'Amsterdam',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 0,
    cancellationPolicy: 'moderate',
  };
  const draft = () => {
    const listing = Listing.draft({ hostId: host, description }).data as Listing;
    listing.pullDomainEvents();
    return listing;
  };

  it('starts as a draft and records ListingDrafted', () => {
    const listing = Listing.draft({ hostId: host, description }).data as Listing;
    expect(listing.status).toBe('draft');
    const [event] = listing.pullDomainEvents();
    expect(event).toBeInstanceOf(ListingDraftedEvent);
    expect(event.payload).toMatchObject({ listingId: listing._id.value, hostId: host.value, ...description });
  });

  it.each([
    [{ title: '' }, InvalidTitle],
    [{ title: '   ' }, InvalidTitle],
    [{ title: 'x'.repeat(101) }, InvalidTitle],
    [{ city: ' ' }, InvalidCity],
    [{ capacity: 0 }, InvalidCapacity],
    [{ capacity: 17 }, InvalidCapacity],
    [{ capacity: 2.5 }, InvalidCapacity],
    [{ nightlyPrice: 99 }, NightlyPriceTooLow],
    [{ cleaningFee: -1 }, InvalidCleaningFee],
    [{ cancellationPolicy: 'lenient' }, UnknownCancellationPolicy],
  ])('refuses %j', (change, exception) => {
    expect(Listing.draft({ hostId: host, description: { ...description, ...change } }).error).toBeInstanceOf(exception);
  });

  it('accepts the bounds', () => {
    const bounds = { title: 'x'.repeat(100), capacity: 16, nightlyPrice: 100 };
    expect(Listing.draft({ hostId: host, description: { ...description, ...bounds } }).isSuccess()).toBe(true);
  });

  it('is published, suspended and published again, keeping the first publication', () => {
    const listing = draft();
    const first = new Date('2026-01-01T00:00:00Z');
    expect(listing.publish(host, first).isSuccess()).toBe(true);
    expect(listing.suspend(host).isSuccess()).toBe(true);
    expect(listing.publish(host, new Date('2026-02-01T00:00:00Z')).isSuccess()).toBe(true);

    const events = listing.pullDomainEvents();
    expect(events.map(event => event.constructor)).toEqual([
      ListingPublishedEvent,
      ListingSuspendedEvent,
      ListingPublishedEvent,
    ]);
    expect(events[2].payload).toMatchObject({ firstPublishedAt: first.toISOString() });
    expect(listing.firstPublishedAt).toEqual(first);
  });

  it('refuses what its state does not allow', () => {
    const listing = draft();
    expect(listing.suspend(host).error).toBeInstanceOf(CannotSuspend);
    listing.publish(host);
    expect(listing.publish(host).error).toBeInstanceOf(CannotPublish);
    expect(listing.archive(host).isSuccess()).toBe(true);
    expect(listing.publish(host).error).toBeInstanceOf(ListingIsArchived);
    expect(listing.describe(description, host).error).toBeInstanceOf(ListingIsArchived);
    expect(listing.archive(host).error).toBeInstanceOf(ListingIsArchived);
  });

  it('is changed by its host only', () => {
    const listing = draft();
    expect(listing.describe(description, stranger).error).toBeInstanceOf(NotTheListingHost);
    expect(listing.publish(stranger).error).toBeInstanceOf(NotTheListingHost);
    expect(listing.archive(stranger).error).toBeInstanceOf(NotTheListingHost);
    expect(listing.pullDomainEvents()).toEqual([]);
  });

  it('replaces its description in any state but archived', () => {
    const listing = draft();
    listing.publish(host);
    expect(listing.describe({ ...description, title: 'Canal loft' }, host).isSuccess()).toBe(true);
    expect(listing.description.value.title).toBe('Canal loft');
    expect(listing.pullDomainEvents()[1]).toBeInstanceOf(ListingDescribedEvent);
    listing.archive(host);
    expect(listing.pullDomainEvents()[0]).toBeInstanceOf(ListingArchivedEvent);
  });

  it('round-trips through its snapshot, recording nothing, and throws on a corrupted one', () => {
    const listing = draft();
    listing.publish(host);
    const rebuilt = Listing.fromSnapshot({ ...listing.toSnapshot(), version: 2 });
    expect(rebuilt.toSnapshot()).toEqual({ ...listing.toSnapshot(), version: 2 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => Listing.fromSnapshot({ ...listing.toSnapshot(), capacity: 0 })).toThrow();
  });
});
