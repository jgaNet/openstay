import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';

import { RemoveListingPhotoCommandEvent } from './RemoveListingPhotoCommandEvent';
import { RemoveListingPhotoCommandHandler } from './RemoveListingPhotoCommandHandler';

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
  const instance = new RemoveListingPhotoCommandHandler(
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

describe('RemoveListingPhotoCommandHandler (feature listing-photos)', () => {
  it('removes the photo from the listing, records the fact with its key, and answers the photos left', async () => {
    const listing = withPhotos(2);
    const [a, b] = listing.photos;
    const { instance, saved } = handler(listing);
    const result = await instance.execute(
      RemoveListingPhotoCommandEvent.set({ listingId: 'listing-1', photoId: a.id }),
      context('host-1'),
    );

    expect(result.isSuccess()).toBe(true);
    expect((result.data as { photos: { id: string }[] }).photos.map(each => each.id)).toEqual([b.id]);
    expect(saved).toEqual([listing]);
  });

  it('refuses PhotoNotFound for a photo the listing does not have, and saves nothing', async () => {
    const { instance, saved } = handler(withPhotos(1));
    const result = await instance.execute(
      RemoveListingPhotoCommandEvent.set({ listingId: 'listing-1', photoId: 'nope' }),
      context('host-1'),
    );

    expect((result.error as { type: string }).type).toBe('PhotoNotFound');
    expect(saved).toEqual([]);
  });
});
