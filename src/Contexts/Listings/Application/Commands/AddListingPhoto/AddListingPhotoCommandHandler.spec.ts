import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IPhotoNormaliser } from '@Contexts/Listings/Application/Ports/IPhotoNormaliser';
import { PhotosNotConfigured } from '@Contexts/Listings/Application/PhotoExceptions';

import { AddListingPhotoCommandEvent } from './AddListingPhotoCommandEvent';
import { AddListingPhotoCommandHandler } from './AddListingPhotoCommandHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
/** The bytes the normaliser writes again: another JPEG, with no metadata (ADR 157). */
const WRITTEN = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06]);

/** A normaliser that writes every photo again as WRITTEN, and remembers what it was given. */
class FakeNormaliser implements IPhotoNormaliser {
  given: Uint8Array[] = [];
  async normalise({ bytes }: { bytes: Uint8Array }) {
    this.given.push(bytes);
    return Result.ok({ bytes: WRITTEN, type: 'image/jpeg' as const, width: 4, height: 3 });
  }
}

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
  bytes = new Map<string, Uint8Array>();
  removed: string[] = [];
  constructor(private readonly refuse = false) {}
  async put(key: string, file: { type: string; bytes: Uint8Array }): Promise<IResult<{ url: string }>> {
    if (this.refuse) return Result.fail(new PhotosNotConfigured());
    this.kept.set(key, file.type);
    this.bytes.set(key, file.bytes);
    return Result.ok({ url: `https://photos.example/${key}` });
  }
  async read(key: string): Promise<IResult<{ type: string; bytes: Uint8Array } | null>> {
    const bytes = this.bytes.get(key);
    return Result.ok(bytes ? { type: this.kept.get(key)!, bytes } : null);
  }
  async remove(key: string): Promise<IResult<undefined>> {
    this.kept.delete(key);
    this.removed.push(key);
    return Result.ok();
  }
}

function handler(listing: Listing | null, files = new FakeFiles(), manages = false) {
  const saved: Listing[] = [];
  const normaliser = new FakeNormaliser();
  const instance = new AddListingPhotoCommandHandler(
    { findById: async () => listing, save: async (it: Listing) => (saved.push(it), Result.ok()) } as never,
    { permissionIn: async () => (manages ? 'manager' : null) } as never,
    files,
    normaliser,
    () => NOW,
  );
  return { instance, saved, files, normaliser };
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
  it('keeps the bytes the normaliser wrote again in the store under a key of the listing, and the listing takes the photo at the store’s address', async () => {
    const listing = draft();
    const { instance, saved, files, normaliser } = handler(listing);
    const result = await instance.execute(add(), context('host-1'));

    expect(result.isSuccess()).toBe(true);
    const [key] = [...files.kept.keys()];
    expect(key).toMatch(/^listings\/[^/]+\/[^/]+$/);
    expect(files.kept.get(key)).toBe('image/jpeg');
    // Never the bytes as they were sent: the ones written again, with no metadata (ADR 157).
    expect(normaliser.given).toEqual([JPEG]);
    expect(files.bytes.get(key)).toEqual(WRITTEN);
    expect(result.data).toEqual({
      id: expect.any(String),
      url: `https://photos.example/${key}`,
      type: 'image/jpeg',
      size: WRITTEN.length,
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

  it('refuses the file, and a caller who may not add a photo, before anything is decoded or stored', async () => {
    const listing = draft();
    const { instance, files, normaliser } = handler(listing);
    expect(typeOf((await instance.execute(add(PDF), context('host-1'))).error)).toBe('UnsupportedPhotoType');
    expect(typeOf((await instance.execute(add(JPEG, ''), context('host-1'))).error)).toBe('InvalidPhotoName');
    expect(files.kept.size).toBe(0);

    const stranger = await instance.execute(add(), context('someone-else'));
    expect(typeOf(stranger.error)).toBe('NotYourListing');
    expect(normaliser.given).toEqual([]);
    expect(files.kept.size).toBe(0);
    expect(files.removed).toEqual([]);
  });

  it('needs a signed-in caller and a listing', async () => {
    expect((await handler(draft()).instance.execute(add(), context())).isFailure()).toBe(true);
    expect(typeOf((await handler(null).instance.execute(add(), context('host-1'))).error)).toBe('NotFound');
  });
});
