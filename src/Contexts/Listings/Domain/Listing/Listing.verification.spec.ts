import { Id } from '@Architecture/Domain';

import { Listing, ListingSnapshot } from './Listing';
import { ListingDescription } from './ListingDescription';
import { ListingStatus } from './ListingStatus';
import { Location } from './Location';
import { VerificationNote } from './VerificationNote';
import { CityRegistrationRule } from './CityRegistrationRule';

const description = (overrides: { title?: string; city?: string } = {}) =>
  ListingDescription.create({
    title: overrides.title ?? 'A flat by the harbour',
    city: overrides.city ?? 'Lisbon',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  }).data as ListingDescription;

const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const admin = new Id('admin-1');
const note = VerificationNote.create('Checked the address against the deeds').data as VerificationNote;
const at = new Date('2026-05-01T09:00:00.000Z');
const place = (latitude: number, longitude: number) => Location.create({ latitude, longitude }).data as Location;

function published(): Listing {
  const listing = Listing.create({ hostId: host, description: description() });
  listing.publish(asHost, CityRegistrationRule.unset(), new Date('2026-01-01T10:00:00Z'));
  listing.locate(asHost, place(38.7, -9.1), null);
  listing.pullDomainEvents();
  return listing;
}

describe('Listing verification (feature 70)', () => {
  it('is verified by an administrator, with the note, the administrator and the time, and records it', () => {
    const listing = published();

    expect(listing.verify(note, admin, at).isSuccess()).toBe(true);
    expect(listing.verifiedAt).toEqual(at);
    expect(listing.toSnapshot().verifiedAt).toBe('2026-05-01T09:00:00.000Z');
    const [recorded] = listing.pullDomainEvents();
    expect(recorded.name).toBe('ListingVerifiedEvent');
    expect(recorded.payload).toEqual({
      listingId: expect.any(String),
      note: 'Checked the address against the deeds',
      adminId: 'admin-1',
      at: '2026-05-01T09:00:00.000Z',
    });
  });

  it('is refused once verified, and records nothing the second time', () => {
    const listing = published();
    listing.verify(note, admin, at);
    listing.pullDomainEvents();

    const again = listing.verify(note, admin, at);
    expect(again.isFailure()).toBe(true);
    expect(listing.pullDomainEvents()).toEqual([]);
  });

  it('is refused for an archived listing, and a draft may be verified', () => {
    const archived = published();
    archived.archive(asHost);
    expect(archived.verify(note, admin, at).isFailure()).toBe(true);
    expect(archived.verifiedAt).toBeNull();

    const draft = Listing.create({ hostId: host, description: description() });
    expect(draft.verify(note, admin, at).isSuccess()).toBe(true);
  });

  it('is undone by a change of city, which reads as not verified again', () => {
    const listing = published();
    listing.verify(note, admin, at);
    listing.pullDomainEvents();

    expect(listing.describe(asHost, description({ city: 'Porto' })).isSuccess()).toBe(true);
    expect(listing.verifiedAt).toBeNull();
    expect(listing.toSnapshot().verifiedAt).toBeNull();
    expect(listing.pullDomainEvents().map(event => event.name)).toEqual(['ListingDescribedEvent']);
  });

  it('keeps the verification for the same city, and for any other change of the description', () => {
    const listing = published();
    listing.verify(note, admin, at);

    listing.describe(asHost, description({ city: 'Lisbon', title: 'A bright flat by the harbour' }));
    expect(listing.verifiedAt).toEqual(at);
  });

  it('is undone by a change of location, and kept by the same location again', () => {
    const listing = published();
    listing.verify(note, admin, at);

    listing.locate(asHost, place(38.7, -9.1), null);
    expect(listing.verifiedAt).toEqual(at);

    listing.locate(asHost, place(41.1, -8.6), null);
    expect(listing.verifiedAt).toBeNull();
  });

  it('is undone by placing a listing that had no place, and is kept by any other change of status', () => {
    const unplaced = Listing.create({ hostId: host, description: description() });
    unplaced.verify(note, admin, at);
    unplaced.locate(asHost, place(38.7, -9.1), null);
    expect(unplaced.verifiedAt).toBeNull();

    const listing = published();
    listing.verify(note, admin, at);
    listing.suspend(asHost);
    listing.publish(asHost, CityRegistrationRule.unset(), new Date('2026-01-01T10:00:00Z'));
    expect(listing.verifiedAt).toEqual(at);
    expect(listing.status).toBe(ListingStatus.PUBLISHED);
  });

  it('is rebuilt from storage as it was, and rebuilding records nothing', () => {
    const listing = published();
    listing.verify(note, admin, at);
    const snapshot: ListingSnapshot = listing.toSnapshot();

    const rebuilt = Listing.fromSnapshot(snapshot);
    expect(rebuilt.verifiedAt).toEqual(at);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });

  it('keeps a note of 1 to 500 characters and refuses the rest', () => {
    expect(VerificationNote.create('x').isSuccess()).toBe(true);
    expect(VerificationNote.create('x'.repeat(500)).isSuccess()).toBe(true);
    expect(VerificationNote.create('').isFailure()).toBe(true);
    expect(VerificationNote.create('x'.repeat(501)).isFailure()).toBe(true);
    expect(VerificationNote.create(42).isFailure()).toBe(true);
  });
});
