import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { InvalidPhotoDimensions, ListingIsArchived, NotYourListing } from './ListingExceptions';
import { ListingPhotoFile } from './ListingPhotoFile';
import { MAX_LISTING_PHOTOS } from './ListingPhoto';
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
const asHost = { id: host, managesOrganisation: false };
const asManager = { id: new Id('manager-1'), managesOrganisation: true };
const asStranger = { id: new Id('stranger-1'), managesOrganisation: false };
const at = new Date('2026-12-08T09:00:00.000Z');
const jpeg = ListingPhotoFile.create('room.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).data as ListingPhotoFile;
const object = (n: number) => ({ key: `listings/l/${n}`, url: `https://photos.example/listings/l/${n}` });
const origin = (n: number) => ({ source: `openai:file_${n}`, sha256: `${n}`.padStart(64, '0') });

function draft(): Listing {
  const listing = Listing.create({ hostId: host, description });
  listing.pullDomainEvents();
  return listing;
}

describe('The photos an import adds to a listing (feature import-listing-photos)', () => {
  it('are taken by the listing’s side only, never once it is archived, and the room left is said before a file is read', () => {
    const listing = draft();
    expect(listing.photoRoomFor(asHost).data).toBe(MAX_LISTING_PHOTOS);
    expect(listing.photoRoomFor(asStranger).error).toBeInstanceOf(NotYourListing);
    expect(listing.photoRoomFor(asManager).error).toBeInstanceOf(NotYourListing);

    listing.moveToOrganisation(host, new Id('org-1'));
    expect(listing.photoRoomFor(asManager).data).toBe(MAX_LISTING_PHOTOS);
    for (let n = 0; n < 3; n++) listing.addPhoto(asManager, jpeg, object(n), at, origin(n));
    expect(listing.photoRoomFor(asHost).data).toBe(MAX_LISTING_PHOTOS - 3);

    listing.archive(asHost);
    expect(listing.photoRoomFor(asHost).error).toBeInstanceOf(ListingIsArchived);
  });

  it('keep their source and their hash, through the snapshot, and change neither the status nor the other photos', () => {
    const listing = draft();
    listing.addPhoto(asHost, jpeg, object(0), at);
    const added = listing.addPhoto(asHost, jpeg, object(1), at, origin(1));
    expect(added.data).toMatchObject({ key: 'listings/l/1', ...origin(1) });
    expect(listing.status).toBe(ListingStatus.DRAFT);

    const again = Listing.fromSnapshot(listing.toSnapshot());
    expect(again.photos[0]).not.toHaveProperty('source');
    expect(again.photos[1]).toMatchObject(origin(1));
    expect(again.pullDomainEvents()).toEqual([]);
  });

  it('are found again by their source or by their hash, and no longer once removed, so that the file can come again', () => {
    const listing = draft();
    const added = listing.addPhoto(asHost, jpeg, object(1), at, origin(1)).data!;

    expect(listing.photoAlreadyImported({ source: 'openai:file_1' })?.id).toBe(added.id);
    expect(listing.photoAlreadyImported({ sha256: origin(1).sha256 })?.id).toBe(added.id);
    expect(listing.photoAlreadyImported({ source: 'openai:file_2', sha256: origin(2).sha256 })).toBeNull();
    // A photo added another way has no source and no hash, and is never taken for an imported one.
    listing.addPhoto(asHost, jpeg, object(3), at);
    expect(listing.photoAlreadyImported({})).toBeNull();

    listing.removePhoto(asHost, added.id);
    expect(listing.photoAlreadyImported({ source: 'openai:file_1' })).toBeNull();
  });

  it('are 12,000 pixels a side and 50 million pixels at most, read before they are decoded', () => {
    expect(ListingPhotoFile.dimensionsAllowed(4032, 3024).isSuccess()).toBe(true);
    expect(ListingPhotoFile.dimensionsAllowed(12_000, 4_000).isSuccess()).toBe(true);
    expect(ListingPhotoFile.dimensionsAllowed(12_001, 10).error).toBeInstanceOf(InvalidPhotoDimensions);
    expect(ListingPhotoFile.dimensionsAllowed(10_000, 5_001).error).toBeInstanceOf(InvalidPhotoDimensions);
    expect(ListingPhotoFile.dimensionsAllowed(0, 10).error).toBeInstanceOf(InvalidPhotoDimensions);
  });
});
