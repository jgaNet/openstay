import { Id } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import {
  CannotPublish,
  CannotSuspend,
  InvalidCapacity,
  InvalidCity,
  InvalidCleaningFee,
  InvalidStayLimits,
  InvalidTouristTax,
  InvalidTitle,
  ListingIsArchived,
  MinNightsAboveMaxNights,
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
  StayLimitsSetEvent,
  TouristTaxDeclaredEvent,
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

  it('takes 1 to 365 nights until its host sets the limits, and records them when set', () => {
    const listing = draft();
    expect(listing.stayLimits.value).toEqual({ minNights: 1, maxNights: 365 });
    expect(listing.setStayLimits({ minNights: 2, maxNights: 2 }, host).isSuccess()).toBe(true);
    expect(listing.stayLimits.value).toEqual({ minNights: 2, maxNights: 2 });
    const [fact] = listing.pullDomainEvents();
    expect(fact).toBeInstanceOf(StayLimitsSetEvent);
    expect(fact.payload).toEqual({ listingId: listing._id.value, minNights: 2, maxNights: 2 });
  });

  it.each([
    [0, 7, InvalidStayLimits],
    [1, 366, InvalidStayLimits],
    [1.5, 7, InvalidStayLimits],
    ['2', 7, InvalidStayLimits],
    [8, 7, MinNightsAboveMaxNights],
  ])('refuses the limits %p to %p', (minNights, maxNights, rule) => {
    const listing = draft();
    expect(listing.setStayLimits({ minNights, maxNights }, host).error).toBeInstanceOf(rule);
    expect(listing.stayLimits.value).toEqual({ minNights: 1, maxNights: 365 });
    expect(listing.pullDomainEvents()).toEqual([]);
  });

  it('lets only its host set the limits, and never once archived', () => {
    const listing = draft();
    expect(listing.setStayLimits({ minNights: 2, maxNights: 9 }, stranger).error).toBeInstanceOf(NotTheListingHost);
    listing.archive(host);
    expect(listing.setStayLimits({ minNights: 2, maxNights: 9 }, host).error).toBeInstanceOf(ListingIsArchived);
  });

  it('has no tourist tax until its host declares one, and records it when declared', () => {
    const listing = draft();
    expect(listing.touristTax.value).toEqual({ touristTax: 0 });
    expect(listing.declareTouristTax(250, host).isSuccess()).toBe(true);
    expect(listing.touristTax.value).toEqual({ touristTax: 250 });
    const [fact] = listing.pullDomainEvents();
    expect(fact).toBeInstanceOf(TouristTaxDeclaredEvent);
    expect(fact.payload).toEqual({ listingId: listing._id.value, perGuestPerNight: 250 });
    expect(listing.declareTouristTax(0, host).isSuccess()).toBe(true);
  });

  it.each([-1, 1.5, '100', null])('refuses the tourist tax %p', perGuestPerNight => {
    const listing = draft();
    expect(listing.declareTouristTax(perGuestPerNight, host).error).toBeInstanceOf(InvalidTouristTax);
    expect(listing.declareTouristTax(100, stranger).error).toBeInstanceOf(NotTheListingHost);
    expect(listing.touristTax.value).toEqual({ touristTax: 0 });
    expect(listing.pullDomainEvents()).toEqual([]);
  });
});
