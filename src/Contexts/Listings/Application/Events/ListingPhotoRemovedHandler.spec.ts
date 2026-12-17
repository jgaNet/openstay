import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';

import { ListingPhotoRemovedEvent } from '@Contexts/Listings/Domain/Listing/ListingEvents';
import { PhotosNotConfigured } from '@Contexts/Listings/Application/PhotoExceptions';

import { ListingPhotoRemovedHandler } from './ListingPhotoRemovedHandler';

const context = {} as ExecutionContext;
const removed = ListingPhotoRemovedEvent.set({
  listingId: 'listing-1',
  photoId: 'photo-1',
  key: 'listings/listing-1/o-1',
});

describe('ListingPhotoRemovedHandler (feature listing-photos)', () => {
  it('removes the object the fact names from the store, and an object already gone is no failure', async () => {
    const asked: string[] = [];
    const handler = new ListingPhotoRemovedHandler({
      put: async () => Result.fail(new PhotosNotConfigured()),
      read: async () => Result.fail(new PhotosNotConfigured()),
      remove: async (key: string) => (asked.push(key), Result.ok()),
    });

    expect((await handler.execute(removed, context)).isSuccess()).toBe(true);
    expect(asked).toEqual(['listings/listing-1/o-1']);
  });

  it('fails the reaction when the store refuses, so that it is recorded and waits', async () => {
    const handler = new ListingPhotoRemovedHandler({
      put: async () => Result.fail(new PhotosNotConfigured()),
      read: async () => Result.fail(new PhotosNotConfigured()),
      remove: async () => Result.fail(new PhotosNotConfigured()),
    });

    expect((await handler.execute(removed, context)).isFailure()).toBe(true);
  });
});
