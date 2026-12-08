import { Id } from '@Architecture/Domain';

import { Listing, PHOTO_UPLOAD_LINK_MINUTES } from './Listing';
import { ListingDescription } from './ListingDescription';
import {
  InvalidPhotoUploadLink,
  ListingIsArchived,
  PhotoUploadLinkClosed,
  PhotoUploadLinkExpired,
  TooManyPhotos,
} from './ListingExceptions';
import { ListingPhotoFile } from './ListingPhotoFile';

const AT = new Date('2026-12-08T10:00:00Z');
const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const stranger = { id: new Id('someone-else'), managesOrganisation: false };
const SECRET = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const jpeg = ListingPhotoFile.create('sea.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]))
  .data as ListingPhotoFile;
const object = (n: number) => ({ key: `listings/l/${n}`, url: `https://photos.example/${n}` });
const minutes = (n: number) => new Date(AT.getTime() + n * 60_000);

function listing(): Listing {
  const description = ListingDescription.create({
    title: 'A flat by the harbour',
    city: 'Lisbon',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  }).data as ListingDescription;
  const made = Listing.create({ hostId: host, description });
  made.pullDomainEvents();
  return made;
}

describe('A listing’s upload link (ADR 129)', () => {
  it('is opened by its host for thirty minutes, and records it without the secret', () => {
    const made = listing();
    const opened = made.openPhotoUploadLink(asHost, SECRET, AT);
    expect(opened.data).toEqual({ secret: SECRET, expiresAt: minutes(PHOTO_UPLOAD_LINK_MINUTES) });
    const events = made.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PhotoUploadLinkOpenedEvent']);
    expect(JSON.stringify(events)).not.toContain(SECRET);
  });

  it('refuses anyone but its host, a secret too short or holding the listing’s id, and an archived listing', () => {
    const made = listing();
    expect(made.openPhotoUploadLink(stranger, SECRET, AT).isFailure()).toBe(true);
    expect(made.openPhotoUploadLink(asHost, 'short', AT).error).toBeInstanceOf(InvalidPhotoUploadLink);
    expect(
      made.openPhotoUploadLink(asHost, `${made._id.value}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`, AT).error,
    ).toBeInstanceOf(InvalidPhotoUploadLink);
    made.archive(asHost);
    expect(made.openPhotoUploadLink(asHost, SECRET, AT).error).toBeInstanceOf(ListingIsArchived);
  });

  it('takes photos through the link until it expires, as many as the listing takes', () => {
    const made = listing();
    made.openPhotoUploadLink(asHost, SECRET, AT);
    made.pullDomainEvents();

    expect(made.addPhotoByLink(SECRET, jpeg, object(0), minutes(29)).isSuccess()).toBe(true);
    expect(made.pullDomainEvents().map(event => event.name)).toEqual(['ListingPhotoAddedEvent']);
    expect(made.addPhotoByLink(SECRET, jpeg, object(1), minutes(30)).error).toBeInstanceOf(PhotoUploadLinkExpired);

    made.openPhotoUploadLink(asHost, OTHER, AT);
    for (let n = 1; n < 20; n++) expect(made.addPhotoByLink(OTHER, jpeg, object(n), AT).isSuccess()).toBe(true);
    expect(made.addPhotoByLink(OTHER, jpeg, object(20), AT).error).toBeInstanceOf(TooManyPhotos);
  });

  it('closes the link before by a new one, and on the host’s word', () => {
    const made = listing();
    made.openPhotoUploadLink(asHost, SECRET, AT);
    made.openPhotoUploadLink(asHost, OTHER, AT);
    expect(made.pullDomainEvents().map(event => event.name)).toEqual([
      'PhotoUploadLinkOpenedEvent',
      'PhotoUploadLinkClosedEvent',
      'PhotoUploadLinkOpenedEvent',
    ]);
    expect(made.addPhotoByLink(SECRET, jpeg, object(0), AT).error).toBeInstanceOf(PhotoUploadLinkClosed);

    expect(made.closePhotoUploadLink(stranger).isFailure()).toBe(true);
    expect(made.closePhotoUploadLink(asHost).isSuccess()).toBe(true);
    expect(made.addPhotoByLink(OTHER, jpeg, object(0), AT).error).toBeInstanceOf(PhotoUploadLinkClosed);
    expect(made.closePhotoUploadLink(asHost).isSuccess()).toBe(true);
    expect(made.pullDomainEvents().map(event => event.name)).toEqual(['PhotoUploadLinkClosedEvent']);
  });

  it('is kept in the snapshot and rebuilt from it; a corrupted one throws', () => {
    const made = listing();
    made.openPhotoUploadLink(asHost, SECRET, AT);
    const snapshot = made.toSnapshot();
    expect(snapshot.photoUploadLink).toEqual({ secret: SECRET, expiresAt: minutes(30).toISOString() });
    const rebuilt = Listing.fromSnapshot(snapshot);
    expect(rebuilt.photoUploadLinkOpen(SECRET, AT).isSuccess()).toBe(true);
    expect(
      Listing.fromSnapshot({ ...snapshot, photoUploadLink: undefined })
        .photoUploadLinkOpen(SECRET, AT)
        .isFailure(),
    ).toBe(true);
    expect(() => Listing.fromSnapshot({ ...snapshot, photoUploadLink: { secret: 'x', expiresAt: 'never' } })).toThrow();
  });
});
