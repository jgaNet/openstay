import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { Id, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { MAX_LISTING_PHOTOS } from '@Contexts/Listings/Domain/Listing/ListingPhoto';
import { ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { PhotoUrlNotAllowed } from '@Contexts/Listings/Application/PhotoExceptions';

import { AddListingPhotoFromUrlCommandEvent } from './AddListingPhotoFromUrlCommandEvent';
import { AddListingPhotoFromUrlCommandHandler } from './AddListingPhotoFromUrlCommandHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
/** The bytes the normaliser writes again, with no metadata (ADR 157). */
const WRITTEN = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00]);

function draft(): Listing {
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
  listing.pullDomainEvents();
  return listing;
}

function handler(listing: Listing | null, holds: Record<string, Uint8Array>, onFetch: () => void = () => undefined) {
  const kept: string[] = [];
  const fetched: string[] = [];
  const normalised: Uint8Array[] = [];
  const instance = new AddListingPhotoFromUrlCommandHandler(
    { findById: async () => listing, save: async () => Result.ok() } as never,
    { permissionIn: async () => null } as never,
    {
      put: async (key: string) => (kept.push(key), Result.ok({ url: `https://photos.example/${key}` })),
      read: async () => Result.ok(null),
      remove: async () => Result.ok(),
    },
    {
      fetch: async (url: string) => {
        onFetch();
        fetched.push(url);
        return holds[url]
          ? Result.ok({ bytes: holds[url], name: url.split('/').pop()! })
          : Result.fail(new PhotoUrlNotAllowed(url, 'not https'));
      },
    },
    {
      normalise: async ({ bytes }: { bytes: Uint8Array }) => {
        normalised.push(bytes);
        return Result.ok({ bytes: WRITTEN, type: 'image/png' as const, width: 1, height: 1 });
      },
    },
    () => NOW,
    'https://akoste.example',
  );
  return { instance, kept, fetched, normalised };
}

const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const fromUrl = (url: string) => AddListingPhotoFromUrlCommandEvent.set({ listingId: 'listing-1', url });

describe('AddListingPhotoFromUrlCommandHandler (feature listing-photos)', () => {
  it('fetches what the address holds through the port, and adds it normalised, as the bytes the site would send', async () => {
    const listing = draft();
    const { instance, kept, normalised } = handler(listing, { 'https://img.example/room.png': PNG });
    const result = await instance.execute(fromUrl('https://img.example/room.png'), context('host-1'));

    expect(result.isSuccess()).toBe(true);
    expect(normalised).toEqual([PNG]);
    expect(result.data).toMatchObject({
      type: 'image/png',
      size: WRITTEN.length,
      url: `https://photos.example/${kept[0]}`,
    });
    expect(listing.photos).toHaveLength(1);
  });

  it('answers the fetcher’s refusal by name, before anything is stored, with the page the host uploads the photo on', async () => {
    const { instance, kept } = handler(draft(), {});
    const result = await instance.execute(fromUrl('http://img.example/room.png'), context('host-1'));

    const error = result.error as { type: string; message: string; context: Record<string, string> };
    expect(error.type).toBe('PhotoUrlNotAllowed');
    expect(error.context.uploadPage).toBe('https://akoste.example/host/#listing-1');
    expect(error.message).toContain('upload the photo from their device on https://akoste.example/host/#listing-1');
    expect(kept).toEqual([]);
  });

  it('decides who may add a photo before fetching the address: a stranger, an archived listing, a full one fetch nothing (ADR 157)', async () => {
    const address = 'https://img.example/room.png';
    const stranger = handler(draft(), { [address]: PNG });
    const refused = await stranger.instance.execute(fromUrl(address), context('someone-else'));
    expect((refused.error as { type: string }).type).toBe('NotYourListing');
    expect(stranger.fetched).toEqual([]);

    const missing = handler(null, { [address]: PNG });
    expect(((await missing.instance.execute(fromUrl(address), context('host-1'))).error as { type: string }).type).toBe(
      'NotFound',
    );
    expect(missing.fetched).toEqual([]);

    const archivedListing = draft();
    archivedListing.archive({ id: new Id('host-1'), managesOrganisation: false });
    const archived = handler(archivedListing, { [address]: PNG });
    expect(
      ((await archived.instance.execute(fromUrl(address), context('host-1'))).error as { type: string }).type,
    ).toBe('ListingIsArchived');
    expect(archived.fetched).toEqual([]);

    const fullListing = draft();
    const file = ListingPhotoFile.create('room.png', PNG).data as ListingPhotoFile;
    for (let n = 0; n < MAX_LISTING_PHOTOS; n++) {
      fullListing.addPhoto(
        { id: new Id('host-1'), managesOrganisation: false },
        file,
        { key: `k${n}`, url: `u${n}` },
        NOW,
      );
    }
    const full = handler(fullListing, { [address]: PNG });
    expect(((await full.instance.execute(fromUrl(address), context('host-1'))).error as { type: string }).type).toBe(
      'TooManyPhotos',
    );
    expect(full.fetched).toEqual([]);
  });

  it('fetches the address before the command’s transaction opens, never inside it (ADR 205)', async () => {
    const unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox());
    const during: boolean[] = [];
    const listing = draft();
    const { instance } = handler(listing, { 'https://img.example/room.png': PNG }, () =>
      during.push(unitOfWork.hasActiveTransaction()),
    );
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const signedIn = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: 'host-1', role: Role.USER },
      eventBus: bus,
      unitOfWork,
    });

    const operation = await instance.handle(bus.publish(fromUrl('https://img.example/room.png'), signedIn));

    expect(operation.status).toBe('SUCCESS');
    expect(during).toEqual([false]);
    expect(listing.photos).toHaveLength(1);
  });
});
