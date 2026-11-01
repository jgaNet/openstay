import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { ListingStatus } from './ListingStatus';

const description = ListingDescription.create({
  title: 'A flat by the harbour',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
}).data as ListingDescription;

const host = new Id('host-1');
const someoneElse = new Id('someone-else');

function drafted(): Listing {
  return Listing.create({ hostId: host, description });
}

describe('Listing', () => {
  it('is drafted by its host, and records that it was drafted', () => {
    const listing = drafted();

    expect(listing.status).toBe(ListingStatus.DRAFT);
    expect(listing.pullDomainEvents().map(event => event.name)).toEqual(['ListingDraftedEvent']);
  });

  it('is published, suspended and published again, keeping the first moment it was published', () => {
    const listing = drafted();
    const first = new Date('2026-01-01T10:00:00Z');

    expect(listing.publish(host, first).isSuccess()).toBe(true);
    expect(listing.suspend(host).isSuccess()).toBe(true);
    expect(listing.publish(host, new Date('2026-02-01T10:00:00Z')).isSuccess()).toBe(true);

    expect(listing.status).toBe(ListingStatus.PUBLISHED);
    expect(listing.firstPublishedAt).toEqual(first);
  });

  it('refuses a change by anyone but its host', () => {
    const listing = drafted();

    expect(listing.publish(someoneElse).isFailure()).toBe(true);
    expect(listing.archive(someoneElse).isFailure()).toBe(true);
    expect(listing.status).toBe(ListingStatus.DRAFT);
  });

  it('refuses publishing an archived listing, suspending one that is not published, and any change once archived', () => {
    const archived = drafted();
    expect(archived.archive(host).isSuccess()).toBe(true);
    expect(archived.publish(host).isFailure()).toBe(true);
    expect(archived.describe(host, description).isFailure()).toBe(true);
    expect(archived.archive(host).isFailure()).toBe(true);

    expect(drafted().suspend(host).isFailure()).toBe(true);
  });

  it('is archived from any state', () => {
    const suspended = drafted();
    suspended.publish(host);
    suspended.suspend(host);

    expect(suspended.archive(host).isSuccess()).toBe(true);
    expect(suspended.status).toBe(ListingStatus.ARCHIVED);
  });

  it('round-trips through its snapshot without recording anything', () => {
    const listing = Listing.fromSnapshot({ ...drafted().toSnapshot(), version: 3 });

    expect(listing.pullDomainEvents()).toEqual([]);
    expect(Listing.fromSnapshot(listing.toSnapshot()).toSnapshot()).toEqual(listing.toSnapshot());
  });
});
