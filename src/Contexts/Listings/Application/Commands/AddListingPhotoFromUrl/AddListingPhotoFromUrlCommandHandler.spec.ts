import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { PhotoUrlNotAllowed } from '@Contexts/Listings/Application/PhotoExceptions';

import { AddListingPhotoFromUrlCommandEvent } from './AddListingPhotoFromUrlCommandEvent';
import { AddListingPhotoFromUrlCommandHandler } from './AddListingPhotoFromUrlCommandHandler';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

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

function handler(listing: Listing | null, holds: Record<string, Uint8Array>) {
  const kept: string[] = [];
  const instance = new AddListingPhotoFromUrlCommandHandler(
    { findById: async () => listing, save: async () => Result.ok() } as never,
    { permissionIn: async () => null } as never,
    {
      put: async (key: string) => (kept.push(key), Result.ok({ url: `https://photos.example/${key}` })),
      remove: async () => Result.ok(),
    },
    {
      fetch: async (url: string) =>
        holds[url]
          ? Result.ok({ bytes: holds[url], name: url.split('/').pop()! })
          : Result.fail(new PhotoUrlNotAllowed(url, 'not https')),
    },
    () => NOW,
    'https://openstay.example',
  );
  return { instance, kept };
}

const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const fromUrl = (url: string) => AddListingPhotoFromUrlCommandEvent.set({ listingId: 'listing-1', url });

describe('AddListingPhotoFromUrlCommandHandler (feature listing-photos)', () => {
  it('fetches what the address holds through the port, and adds it as the bytes the site would send', async () => {
    const listing = draft();
    const { instance, kept } = handler(listing, { 'https://img.example/room.png': PNG });
    const result = await instance.execute(fromUrl('https://img.example/room.png'), context('host-1'));

    expect(result.isSuccess()).toBe(true);
    expect(result.data).toMatchObject({
      type: 'image/png',
      size: PNG.length,
      url: `https://photos.example/${kept[0]}`,
    });
    expect(listing.photos).toHaveLength(1);
  });

  it('answers the fetcher’s refusal by name, before anything is stored, with the page the host uploads the photo on', async () => {
    const { instance, kept } = handler(draft(), {});
    const result = await instance.execute(fromUrl('http://img.example/room.png'), context('host-1'));

    const error = result.error as { type: string; message: string; context: Record<string, string> };
    expect(error.type).toBe('PhotoUrlNotAllowed');
    expect(error.context.uploadPage).toBe('https://openstay.example/host/#listing-1');
    expect(error.message).toContain('upload the photo from their device on https://openstay.example/host/#listing-1');
    expect(kept).toEqual([]);
  });
});
