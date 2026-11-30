import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { PhotosNotConfigured } from '@Contexts/Listings/Application/PhotoExceptions';

import { AddListingPhotoCommandEvent } from './AddListingPhotoCommandEvent';
import { AddListingPhotoCommandHandler } from './AddListingPhotoCommandHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);

function draft(hostId = 'host-1'): Listing {
  const listing = Listing.create({
    hostId: new Id(hostId),
    description: ListingDescription.create({
      title: 'A flat',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    }).data as ListingDescription,
  });
  listing.pullDomainEvents();
  return listing;
}

/** A store that remembers what it holds; `refuse` makes it the one of a server with no store. */
class FakeFiles implements IListingPhotoFiles {
  kept = new Map<string, string>();
  removed: string[] = [];
  constructor(private readonly refuse = false) {}
  async put(key: string, file: { type: string }): Promise<IResult<{ url: string }>> {
    if (this.refuse) return Result.fail(new PhotosNotConfigured());
    this.kept.set(key, file.type);
    return Result.ok({ url: `https://photos.example/${key}` });
  }
  async remove(key: string): Promise<IResult<undefined>> {
    this.kept.delete(key);
    this.removed.push(key);
    return Result.ok();
  }
}

function handler(listing: Listing | null, files = new FakeFiles(), manages = false) {
  const saved: Listing[] = [];
  const instance = new AddListingPhotoCommandHandler(
    { findById: async () => listing, save: async (it: Listing) => (saved.push(it), Result.ok()) } as never,
    { permissionIn: async () => (manages ? 'manager' : null) } as never,
    files,
    () => NOW,
  );
  return { instance, saved, files };
}

const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const add = (bytes = JPEG, name = 'room.jpg') =>
  AddListingPhotoCommandEvent.set({ listingId: 'listing-1', name, bytes });
const typeOf = (error: unknown) => (error as { type?: string }).type;

describe('AddListingPhotoCommandHandler (feature listing-photos)', () => {
  it('keeps the bytes in the store under a key of the listing, and the listing takes the photo at the store’s address', async () => {
    const listing = draft();
    const { instance, saved, files } = handler(listing);
    const result = await instance.execute(add(), context('host-1'));

    expect(result.isSuccess()).toBe(true);
    const [key] = [...files.kept.keys()];
    expect(key).toMatch(/^listings\/[^/]+\/[^/]+$/);
    expect(files.kept.get(key)).toBe('image/jpeg');
    expect(result.data).toEqual({
      id: expect.any(String),
      url: `https://photos.example/${key}`,
      type: 'image/jpeg',
      size: JPEG.length,
      addedAt: NOW.toISOString(),
    });
    expect(saved).toEqual([listing]);
    expect(listing.photos).toHaveLength(1);
  });

  it('refuses PhotosNotConfigured when there is no store, and records nothing', async () => {
    const listing = draft();
    const { instance, saved } = handler(listing, new FakeFiles(true));
    const result = await instance.execute(add(), context('host-1'));

    expect(typeOf(result.error)).toBe('PhotosNotConfigured');
    expect(saved).toEqual([]);
    expect(listing.photos).toEqual([]);
  });

  it('lets the file be refused before anything is stored, and the listing refuse after, removing the object again', async () => {
    const listing = draft();
    const { instance, files } = handler(listing);
    expect(typeOf((await instance.execute(add(PDF), context('host-1'))).error)).toBe('UnsupportedPhotoType');
    expect(typeOf((await instance.execute(add(JPEG, ''), context('host-1'))).error)).toBe('InvalidPhotoName');
    expect(files.kept.size).toBe(0);

    const stranger = await instance.execute(add(), context('someone-else'));
    expect(typeOf(stranger.error)).toBe('NotYourListing');
    expect(files.kept.size).toBe(0);
    expect(files.removed).toHaveLength(1);
  });

  it('needs a signed-in caller and a listing', async () => {
    expect((await handler(draft()).instance.execute(add(), context())).isFailure()).toBe(true);
    expect(typeOf((await handler(null).instance.execute(add(), context('host-1'))).error)).toBe('NotFound');
  });
});
