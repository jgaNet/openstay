import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { ListingPhotoFile } from './ListingPhotoFile';
import { MAX_LISTING_PHOTOS } from './ListingPhoto';

const description = () =>
  ListingDescription.create({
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
const at = new Date('2026-11-30T09:00:00.000Z');

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const jpeg = (name = 'room.jpg') => ListingPhotoFile.create(name, JPEG).data as ListingPhotoFile;
const object = (n: number) => ({ key: `listings/l/${n}`, url: `https://photos.example/listings/l/${n}` });

function draft(): Listing {
  const listing = Listing.create({ hostId: host, description: description() });
  listing.pullDomainEvents();
  return listing;
}

function withPhotos(count: number): Listing {
  const listing = draft();
  for (let n = 0; n < count; n++) listing.addPhoto(asHost, jpeg(), object(n), at);
  listing.pullDomainEvents();
  return listing;
}

describe('The photos of a listing (feature listing-photos)', () => {
  it('are added by the host, kept in order with the object they are and the time, and recorded', () => {
    const listing = draft();

    const added = listing.addPhoto(asHost, jpeg(), object(1), at);
    expect(added.isSuccess()).toBe(true);
    expect(added.data).toEqual({
      id: expect.any(String),
      key: 'listings/l/1',
      url: 'https://photos.example/listings/l/1',
      type: 'image/jpeg',
      size: JPEG.length,
      addedAt: '2026-11-30T09:00:00.000Z',
    });
    const first = added.data!.id;
    const second = listing.addPhoto(asHost, jpeg(), object(2), at).data!.id;
    expect(listing.photos.map(each => each.id)).toEqual([first, second]);
    expect(listing.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      ['ListingPhotoAddedEvent', { listingId: listing._id.value, photoId: first, key: 'listings/l/1' }],
      ['ListingPhotoAddedEvent', { listingId: listing._id.value, photoId: second, key: 'listings/l/2' }],
    ]);
  });

  it('are added by a manager of its organisation and by nobody else, and never on an archived listing', () => {
    const listing = draft();
    listing.moveToOrganisation(host, new Id('org-1'));
    expect(listing.addPhoto(asManager, jpeg(), object(1), at).isSuccess()).toBe(true);
    expect(listing.addPhoto(asStranger, jpeg(), object(2), at).error?.type).toBe('NotYourListing');
    expect(
      listing.reorderPhotos(
        asStranger,
        listing.photos.map(each => each.id),
      ).error?.type,
    ).toBe('NotYourListing');
    expect(listing.removePhoto(asStranger, listing.photos[0].id).error?.type).toBe('NotYourListing');

    listing.archive(asHost);
    expect(listing.addPhoto(asHost, jpeg(), object(3), at).error?.type).toBe('ListingIsArchived');
    expect(
      listing.reorderPhotos(
        asHost,
        listing.photos.map(each => each.id),
      ).error?.type,
    ).toBe('ListingIsArchived');
    expect(listing.removePhoto(asHost, listing.photos[0].id).error?.type).toBe('ListingIsArchived');
    expect(listing.photos).toHaveLength(1);
  });

  it('are twenty at most', () => {
    const listing = withPhotos(MAX_LISTING_PHOTOS);
    expect(listing.addPhoto(asHost, jpeg(), object(99), at).error?.type).toBe('TooManyPhotos');
    expect(listing.photos).toHaveLength(MAX_LISTING_PHOTOS);
    expect(listing.pullDomainEvents()).toEqual([]);
  });

  it('are put in a new order, the first the cover, and the order is the same set', () => {
    const listing = withPhotos(3);
    const [a, b, c] = listing.photos.map(each => each.id);

    expect(listing.reorderPhotos(asHost, [c, a, b]).isSuccess()).toBe(true);
    expect(listing.photos.map(each => each.id)).toEqual([c, a, b]);
    expect(listing.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      ['ListingPhotosReorderedEvent', { listingId: listing._id.value, photoIds: [c, a, b] }],
    ]);

    expect(listing.reorderPhotos(asHost, [a, b]).error?.type).toBe('InvalidPhotoOrder');
    expect(listing.reorderPhotos(asHost, [a, b, c, 'other']).error?.type).toBe('InvalidPhotoOrder');
    expect(listing.reorderPhotos(asHost, [a, a, b]).error?.type).toBe('InvalidPhotoOrder');
    expect(listing.reorderPhotos(asHost, 'c,a,b').error?.type).toBe('InvalidPhotoOrder');
    expect(listing.photos.map(each => each.id)).toEqual([c, a, b]);
    expect(listing.pullDomainEvents()).toEqual([]);
  });

  it('are removed one by one, recorded with the object to remove, and a photo the listing does not have is refused', () => {
    const listing = withPhotos(2);
    const [a, b] = listing.photos;

    expect(listing.removePhoto(asHost, a.id).isSuccess()).toBe(true);
    expect(listing.photos.map(each => each.id)).toEqual([b.id]);
    expect(listing.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      ['ListingPhotoRemovedEvent', { listingId: listing._id.value, photoId: a.id, key: a.key }],
    ]);
    expect(listing.removePhoto(asHost, a.id).error?.type).toBe('PhotoNotFound');
    // Room for a new photo once one is gone.
    const full = withPhotos(MAX_LISTING_PHOTOS);
    full.removePhoto(asHost, full.photos[0].id);
    expect(full.addPhoto(asHost, jpeg(), object(99), at).isSuccess()).toBe(true);
  });

  it('survive the round-trip through the snapshot, in order, and a corrupted photo is refused at rebuild', () => {
    const listing = withPhotos(2);
    const snapshot = listing.toSnapshot();
    expect(snapshot.photos).toEqual(listing.photos);

    const rebuilt = Listing.fromSnapshot(snapshot);
    expect(rebuilt.photos).toEqual(listing.photos);
    expect(rebuilt.pullDomainEvents()).toEqual([]);

    expect(() =>
      Listing.fromSnapshot({ ...snapshot, photos: [{ ...snapshot.photos[0], type: 'application/pdf' }] }),
    ).toThrow(/unknown type/);
    expect(() =>
      Listing.fromSnapshot({ ...snapshot, photos: [{ ...snapshot.photos[0], addedAt: 'yesterday' }] }),
    ).toThrow(/no time/);
    expect(() => Listing.fromSnapshot({ ...snapshot, photos: [snapshot.photos[0], snapshot.photos[0]] })).toThrow(
      /twice/,
    );
  });
});
