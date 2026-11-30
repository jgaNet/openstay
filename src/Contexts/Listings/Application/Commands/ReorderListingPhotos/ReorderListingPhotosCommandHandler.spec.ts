import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';

import { ReorderListingPhotosCommandEvent } from './ReorderListingPhotosCommandEvent';
import { ReorderListingPhotosCommandHandler } from './ReorderListingPhotosCommandHandler';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const at = new Date('2026-11-30T10:00:00.000Z');

function withPhotos(count: number): Listing {
  const listing = Listing.create({
    hostId: new Id('host-1'),
    description: ListingDescription.create({
      title: 'A flat',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    }).data as ListingDescription,
  });
  const by = { id: new Id('host-1'), managesOrganisation: false };
  for (let n = 0; n < count; n++) {
    listing.addPhoto(
      by,
      ListingPhotoFile.create('a.jpg', JPEG).data as ListingPhotoFile,
      { key: `k${n}`, url: `u${n}` },
      at,
    );
  }
  listing.pullDomainEvents();
  return listing;
}

function handler(listing: Listing | null) {
  const saved: Listing[] = [];
  const instance = new ReorderListingPhotosCommandHandler(
    { findById: async () => listing, save: async (it: Listing) => (saved.push(it), Result.ok()) } as never,
    { permissionIn: async () => null } as never,
  );
  return { instance, saved };
}

const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;

describe('ReorderListingPhotosCommandHandler (feature listing-photos)', () => {
  it('puts the photos in the order given, and answers them in it', async () => {
    const listing = withPhotos(3);
    const [a, b, c] = listing.photos.map(each => each.id);
    const { instance, saved } = handler(listing);
    const result = await instance.execute(
      ReorderListingPhotosCommandEvent.set({ listingId: 'listing-1', photoIds: [c, a, b] }),
      context('host-1'),
    );

    expect(result.isSuccess()).toBe(true);
    expect((result.data as { photos: { id: string; url: string }[] }).photos.map(each => each.id)).toEqual([c, a, b]);
    expect((result.data as { photos: Record<string, unknown>[] }).photos[0]).not.toHaveProperty('key');
    expect(saved).toEqual([listing]);
  });

  it('refuses InvalidPhotoOrder for an order that is not the same set, and saves nothing', async () => {
    const listing = withPhotos(2);
    const { instance, saved } = handler(listing);
    const result = await instance.execute(
      ReorderListingPhotosCommandEvent.set({ listingId: 'listing-1', photoIds: [listing.photos[0].id] }),
      context('host-1'),
    );

    expect((result.error as { type: string }).type).toBe('InvalidPhotoOrder');
    expect(saved).toEqual([]);
  });
});
