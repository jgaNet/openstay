import { publicName } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import { ListingSnapshot } from '@Contexts/Listings/Domain/Listing/DTOs';
import { seenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

const fields = {
  title: 'Sea view flat',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

const description = (overrides: Partial<typeof fields> = {}) => {
  const result = ListingDescription.from({ ...fields, ...overrides });
  if (result.isFailure()) throw new Error(result.error.message);
  return result.data;
};

const draft = (hostId = 'host-1') => Listing.create({ hostId, description: description() });

describe('ListingDescription', () => {
  it('trims the title and the city and keeps the other fields as they are', () => {
    const value = description({ title: '  Loft  ', city: ' Porto ' }).value;

    expect(value).toEqual({
      title: 'Loft',
      city: 'Porto',
      capacity: 4,
      nightlyPrice: 12000,
      cleaningFee: 3000,
      cancellationPolicy: CancellationPolicy.MODERATE,
    });
  });

  it.each([
    ['an empty title', { title: '' }, 'TitleInvalid'],
    ['a title of only spaces', { title: '   ' }, 'TitleInvalid'],
    ['a title over 100 characters', { title: 'x'.repeat(101) }, 'TitleInvalid'],
    ['a blank city', { city: '  ' }, 'CityBlank'],
    ['no guest at all', { capacity: 0 }, 'CapacityOutOfRange'],
    ['17 guests', { capacity: 17 }, 'CapacityOutOfRange'],
    ['a fractional capacity', { capacity: 2.5 }, 'CapacityOutOfRange'],
    ['a nightly price under 100 cents', { nightlyPrice: 99 }, 'NightlyPriceTooLow'],
    ['a negative cleaning fee', { cleaningFee: -1 }, 'CleaningFeeInvalid'],
    ['an unknown cancellation policy', { cancellationPolicy: 'lenient' }, 'UnknownCancellationPolicy'],
  ])('refuses %s with its own name', (_, overrides, type) => {
    const result = ListingDescription.from({ ...fields, ...overrides });

    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe(type);
  });

  it('accepts a title of exactly 100 characters, and a cleaning fee of 0', () => {
    expect(description({ title: 'x'.repeat(100), cleaningFee: 0 }).value.title).toHaveLength(100);
  });
});

describe('Listing', () => {
  it('is drafted with a fresh id, its creation recorded', () => {
    const listing = draft('host-1');

    expect(listing.id.value).toEqual(expect.any(String));
    expect(listing.status).toBe(ListingStatus.DRAFT);
    expect(listing.version).toBe(0);
    expect(listing.pullDomainEvents().map(event => publicName(event))).toEqual(['ListingDrafted']);
  });

  it('keeps the moment it was first published, whatever happens after', () => {
    const listing = draft();
    listing.pullDomainEvents();
    const first = new Date('2026-01-01T10:00:00Z');
    const later = new Date('2026-02-01T10:00:00Z');

    listing.publish(first);
    listing.suspend();
    listing.publish(later);

    expect(listing.toSnapshot().firstPublishedAt).toBe(first.toISOString());
    expect(listing.pullDomainEvents().map(event => publicName(event))).toEqual([
      'ListingPublished',
      'ListingSuspended',
      'ListingPublished',
    ]);
  });

  it('refuses publishing an archived listing, publishing twice, and suspending one that is not published', () => {
    const archived = draft();
    archived.archive();
    expect(archived.publish().isFailure()).toBe(true);

    const published = draft();
    published.publish();
    expect(published.publish().isFailure()).toBe(true);

    expect(draft().suspend().isFailure()).toBe(true);
  });

  it('changes nothing once archived, and archives from any state only once', () => {
    const listing = draft();
    listing.publish();
    expect(listing.archive().isSuccess()).toBe(true);

    expect(listing.archive().isFailure()).toBe(true);
    expect(listing.describe(description({ title: 'Other' })).isFailure()).toBe(true);
    expect(listing.status).toBe(ListingStatus.ARCHIVED);
  });

  it('replaces its description at any time until it is archived', () => {
    const listing = draft();
    listing.publish();
    listing.suspend();
    expect(listing.describe(description({ title: 'Renamed' })).isSuccess()).toBe(true);
    expect(listing.description.value.title).toBe('Renamed');

    listing.archive();
    expect(listing.describe(description({ title: 'Too late' })).isFailure()).toBe(true);
    expect(listing.description.value.title).toBe('Renamed');
  });

  it('is changed by its host only, and is not found by anyone who does not see it', () => {
    const listing = draft('host-1');

    expect(listing.authorize('host-1', undefined).isSuccess()).toBe(true);
    expect(listing.authorize('someone-else', undefined).isFailure()).toBe(true);
    expect(listing.authorize('someone-else', undefined).error?.type).toBe('NotFound');

    listing.publish();
    expect(listing.authorize('someone-else', undefined).error?.type).toBe('ListingNotYours');
  });

  it('lets a manager of its organisation change it, shows a viewer of it and changes nothing for them', () => {
    const listing = draft('host-1');
    expect(listing.moveToOrganisation('org-1').isSuccess()).toBe(true);

    expect(listing.authorize('manager-1', 'manager').isSuccess()).toBe(true);
    expect(listing.authorize('viewer-1', 'viewer').error?.type).toBe('ListingNotYours');
    expect(listing.authorize('someone-else', undefined).error?.type).toBe('NotFound');
    expect(listing.isHostedBy('manager-1')).toBe(false);
    expect(listing.isHostedBy('host-1')).toBe(true);
  });

  it('rebuilds from its snapshot, recording nothing, and refuses corrupted data by throwing', () => {
    const snapshot: ListingSnapshot = {
      ...draft('host-1').toSnapshot(),
      status: ListingStatus.SUSPENDED,
      version: 3,
    };

    const rebuilt = Listing.fromSnapshot(snapshot);

    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => Listing.fromSnapshot({ ...snapshot, status: 'lost' as ListingStatus })).toThrow();
  });
});

describe('seenBy', () => {
  it('shows a published listing to anyone, and any other to its host only', () => {
    const published = { hostId: 'host-1', status: ListingStatus.PUBLISHED };
    const draftListing = { hostId: 'host-1', status: ListingStatus.DRAFT };

    expect(seenBy(published, { id: undefined, memberOf: [] })).toBe(true);
    expect(seenBy(draftListing, { id: undefined, memberOf: [] })).toBe(false);
    expect(seenBy(draftListing, { id: 'host-1', memberOf: [] })).toBe(true);
    expect(seenBy(draftListing, { id: 'host-2', memberOf: [] })).toBe(false);
  });

  it('shows a draft of an organisation to the members of that organisation, and to no other', () => {
    const inOrganisation = { hostId: 'host-1', status: ListingStatus.DRAFT, organisationId: 'org-1' };

    expect(seenBy(inOrganisation, { id: 'viewer-1', memberOf: ['org-1'] })).toBe(true);
    expect(seenBy(inOrganisation, { id: 'viewer-2', memberOf: ['org-2'] })).toBe(false);
  });
});
