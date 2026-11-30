import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { ListingPhotoRemovedEvent } from '@Contexts/Listings/Domain/Listing/ListingEvents';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';

/**
 * Removes the object of a photo from the store once the listing's fact is durable (feature listing-photos, ADR 108): the reaction runs
 * after the commit, at least once, so an object already gone is no failure; a store that refuses, or none configured, fails the
 * reaction, which is recorded on the operation and waits — the listing no longer shows the photo either way.
 */
export class ListingPhotoRemovedHandler extends EventHandler<ListingPhotoRemovedEvent> {
  constructor(private readonly files: IListingPhotoFiles) {
    super();
  }

  async execute(event: ListingPhotoRemovedEvent, _context: ExecutionContext): Promise<IResult<unknown>> {
    return this.files.remove(event.payload.key);
  }
}
