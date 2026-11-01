import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ListingNotSaveable } from '@Contexts/Listings/Domain/Favourites/FavouritesExceptions';
import {
  ListingFavouritedEvent,
  ListingUnfavouritedEvent,
} from '@Contexts/Listings/Domain/Favourites/Events/FavouriteEvents';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/** One listing a traveller saved, and the moment it was saved. */
export interface SavedListing {
  listingId: string;
  savedAt: string;
}

/** What the database holds of a traveller's favourites, as it was last written. */
export interface FavouritesSnapshot {
  id: string;
  travellerId: string;
  saved: SavedListing[];
  version: number;
}

/**
 * The listings one traveller saved to come back to, the first saved first. Only a published listing can be saved; a
 * listing already saved changes nothing, and so does removing one that is not saved. A listing that is suspended or
 * archived after it was saved stays here: the list says what the listing is now, and a traveller may still remove it.
 *
 * The aggregate is the traveller's own: the handler loads it by the caller's identity, so no one reads or changes
 * another's list. The time is a parameter with a default, as in every aggregate of this context.
 */
export class Favourites extends AggregateRoot {
  readonly travellerId: string;
  #saved: SavedListing[];

  private constructor(id: Id, travellerId: string, saved: SavedListing[], version: number) {
    super(id, version);
    this.travellerId = travellerId;
    this.#saved = saved;
  }

  /** The favourites of a traveller who has saved nothing yet: an empty list, and a new identity. */
  static create({ travellerId }: { travellerId: string }): Favourites {
    return new Favourites(Id.generate(), travellerId, [], 0);
  }

  /** Rebuilds the favourites from storage: records nothing. */
  static fromSnapshot(snapshot: FavouritesSnapshot): Favourites {
    return new Favourites(
      new Id(snapshot.id),
      snapshot.travellerId,
      snapshot.saved.map(saved => ({ ...saved })),
      snapshot.version,
    );
  }

  /** The saved listings, the first saved first. */
  get saved(): SavedListing[] {
    return this.#saved.map(saved => ({ ...saved }));
  }

  holds(listingId: string): boolean {
    return this.#saved.some(saved => saved.listingId === listingId);
  }

  /**
   * Saves a listing, if it is published. Saving one already saved changes nothing. A listing in any other state is
   * refused as ListingNotSaveable: the caller has already checked that the traveller may see it.
   */
  favourite({
    listing,
    at = new Date().toISOString(),
  }: {
    listing: { id: string; status: ListingStatus };
    at?: string;
  }): IResult<unknown> {
    if (this.holds(listing.id)) return Result.ok();
    if (listing.status !== ListingStatus.PUBLISHED) return Result.fail(new ListingNotSaveable());

    this.#saved.push({ listingId: listing.id, savedAt: at });
    this.record(ListingFavouritedEvent.set({ travellerId: this.travellerId, listingId: listing.id, savedAt: at }));
    return Result.ok();
  }

  /** Removes a listing from the list, if it is there. Removing one that is not saved changes nothing. */
  unfavourite({ listingId }: { listingId: string }): IResult<unknown> {
    if (!this.holds(listingId)) return Result.ok();

    this.#saved = this.#saved.filter(saved => saved.listingId !== listingId);
    this.record(ListingUnfavouritedEvent.set({ travellerId: this.travellerId, listingId }));
    return Result.ok();
  }

  toSnapshot(): FavouritesSnapshot {
    return {
      id: this._id.value,
      travellerId: this.travellerId,
      saved: this.saved,
      version: this.version,
    };
  }
}
