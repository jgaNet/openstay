import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { ListingStatus } from './ListingStatus';
import { ReinstatementNote } from './ReinstatementNote';
import { SuspendedBy } from './SuspendedBy';
import { CityRegistrationRule } from './CityRegistrationRule';

const description = ListingDescription.create({
  title: 'A flat by the harbour',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
}).data as ListingDescription;

const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const note = ReinstatementNote.create('The photographs were of another place').data as ReinstatementNote;
const admin = new Id('admin-1');

function published(): Listing {
  const listing = Listing.create({ hostId: host, description });
  listing.publish(asHost, CityRegistrationRule.unset(), new Date('2026-01-01T10:00:00Z'));
  listing.pullDomainEvents();
  return listing;
}

describe('Listing suspended by moderation (feature 65)', () => {
  it('is suspended by moderation once, and records it once', () => {
    const listing = published();

    listing.suspendByModeration();
    expect(listing.status).toBe(ListingStatus.SUSPENDED);
    expect(listing.suspendedBy).toBe(SuspendedBy.MODERATION);
    expect(listing.pullDomainEvents().map(event => event.name)).toEqual(['ListingSuspendedByModerationEvent']);

    listing.suspendByModeration();
    expect(listing.pullDomainEvents()).toEqual([]);
  });

  it('is suspended by moderation over a suspension its host made, and an archived one stays archived', () => {
    const listing = published();
    listing.suspend(asHost);
    listing.suspendByModeration();
    expect(listing.suspendedBy).toBe(SuspendedBy.MODERATION);

    const archived = published();
    archived.archive(asHost);
    archived.suspendByModeration();
    expect(archived.status).toBe(ListingStatus.ARCHIVED);
    expect(archived.suspendedBy).toBeNull();
  });

  it('is not published again by its host or a manager, and its host cannot suspend it', () => {
    const listing = published();
    listing.suspendByModeration();

    expect(listing.publish(asHost, CityRegistrationRule.unset(), new Date('2026-01-01T10:00:00Z')).isFailure()).toBe(
      true,
    );
    expect(
      listing
        .publish(
          { id: new Id('manager'), managesOrganisation: true },
          CityRegistrationRule.unset(),
          new Date('2026-01-01T10:00:00Z'),
        )
        .isFailure(),
    ).toBe(true);
    expect(listing.suspend(asHost).isFailure()).toBe(true);
    expect(listing.status).toBe(ListingStatus.SUSPENDED);
  });

  it('is reinstated by an administrator: published again, with no suspension', () => {
    const listing = published();
    listing.suspendByModeration();
    listing.pullDomainEvents();

    const at = new Date('2026-05-02T10:15:00.000Z');
    expect(listing.reinstate(note, admin, at).isSuccess()).toBe(true);
    expect(listing.status).toBe(ListingStatus.PUBLISHED);
    expect(listing.suspendedBy).toBeNull();
    const recorded = listing.pullDomainEvents();
    expect(recorded.map(event => event.name)).toEqual(['ListingReinstatedEvent']);
    expect(recorded[0].payload).toEqual({
      listingId: expect.any(String),
      note: note.value,
      adminId: admin.value,
      at: '2026-05-02T10:15:00.000Z',
      hostId: host.value,
      title: 'A flat by the harbour',
    });
  });

  it('refuses to reinstate a listing its host suspended, or one not suspended', () => {
    const hostSuspended = published();
    hostSuspended.suspend(asHost);
    expect(hostSuspended.reinstate(note, admin, new Date()).isFailure()).toBe(true);
    expect(hostSuspended.status).toBe(ListingStatus.SUSPENDED);
    expect(hostSuspended.pullDomainEvents().map(event => event.name)).toEqual(['ListingSuspendedEvent']);

    expect(published().reinstate(note, admin, new Date()).isFailure()).toBe(true);
  });

  it('is archived by its host after moderation suspended it, with no suspension left', () => {
    const listing = published();
    listing.suspendByModeration();

    expect(listing.archive(asHost).isSuccess()).toBe(true);
    expect(listing.status).toBe(ListingStatus.ARCHIVED);
    expect(listing.suspendedBy).toBeNull();
  });

  it('reads who suspended it back from storage, and refuses a suspension that does not match its status', () => {
    const snapshot = published().toSnapshot();
    expect(Listing.fromSnapshot({ ...snapshot, status: 'suspended', suspendedBy: 'moderation' }).suspendedBy).toBe(
      SuspendedBy.MODERATION,
    );
    expect(() => Listing.fromSnapshot({ ...snapshot, status: 'suspended', suspendedBy: null })).toThrow();
    expect(() => Listing.fromSnapshot({ ...snapshot, status: 'published', suspendedBy: 'host' })).toThrow();
    expect(() => Listing.fromSnapshot({ ...snapshot, status: 'suspended', suspendedBy: 'admin' })).toThrow();
  });
});

describe('ReinstatementNote', () => {
  it('is 1 to 500 characters', () => {
    expect(ReinstatementNote.create('a').isSuccess()).toBe(true);
    expect(ReinstatementNote.create('a'.repeat(500)).isSuccess()).toBe(true);
    expect(ReinstatementNote.create('').isFailure()).toBe(true);
    expect(ReinstatementNote.create('a'.repeat(501)).isFailure()).toBe(true);
    expect(ReinstatementNote.create(42).isFailure()).toBe(true);
  });
});

describe('Listing given back on appeal (ADR 154)', () => {
  it('lifts a suspension by moderation once, publishing the listing again, and leaves any other state as it is', () => {
    const listing = published();
    expect(listing.liftModerationSuspension()).toBe(false);

    listing.suspendByModeration();
    listing.pullDomainEvents();
    expect(listing.liftModerationSuspension()).toBe(true);
    expect(listing.status).toBe(ListingStatus.PUBLISHED);
    expect(listing.suspendedBy).toBeNull();
    expect(listing.pullDomainEvents().map(event => event.name)).toEqual(['ListingModerationSuspensionLiftedEvent']);

    expect(listing.liftModerationSuspension()).toBe(false);
    expect(listing.pullDomainEvents()).toEqual([]);
  });
});
