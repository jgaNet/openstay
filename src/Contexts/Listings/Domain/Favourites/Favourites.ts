import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ListingFavouritedEvent, ListingUnfavouritedEvent } from './FavouriteEvents';
import { ListingNotPublished } from './FavouriteExceptions';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

export interface FavouriteSnapshot {
  id: string;
  travellerId: string;
  /** The listings saved, the first saved first. */
  listings: { listingId: string; savedAt: string }[];
  /** As stored: validated by `fromSnapshot`, never trusted. */
  version: number;
}

/**
 * A traveller's favourites: the published listings they saved, in the order they were saved. The rules are the
 * aggregate's: a listing is saved only while it is published, saving one already saved changes nothing, and removing
 * one not saved changes nothing. The list has no fact of its own when it is opened; its facts are the saves and the
 * removals, each recorded where it happens.
 */
export class Favourites extends AggregateRoot {
  readonly #travellerId: Id;
  #saved: { listingId: string; savedAt: Date }[];

  private constructor(id: Id, travellerId: Id, saved: { listingId: string; savedAt: Date }[], version: number) {
    super(id, version);
    this.#travellerId = travellerId;
    this.#saved = saved;
  }

  /** A traveller's list, with nothing saved yet. Its identity is generated here. */
  static forTraveller(travellerId: Id): Favourites {
    return new Favourites(Id.generate(), travellerId, [], 0);
  }

  /** Rebuilds a list from storage. It records nothing, and throws on corrupted data: that is a programming error, not a refusal. */
  static fromSnapshot(snapshot: FavouriteSnapshot): Favourites {
    const saved = snapshot.listings.map(each => ({ listingId: each.listingId, savedAt: new Date(each.savedAt) }));
    if (new Set(saved.map(each => each.listingId)).size !== saved.length) {
      throw new Error(`Favourites ${snapshot.id} holds a listing twice`);
    }
    if (saved.some(each => Number.isNaN(each.savedAt.getTime()))) {
      throw new Error(`Favourites ${snapshot.id} holds a save time that is not a time`);
    }
    return new Favourites(new Id(snapshot.id), new Id(snapshot.travellerId), saved, snapshot.version);
  }

  get travellerId(): Id {
    return this.#travellerId;
  }

  /**
   * Saves a listing, as the listing is now: only a published one can be saved, which is decided here from its status.
   * It answers whether the list changed; saving one already saved answers false and records nothing.
   */
  favourite({
    listingId,
    status,
    at = new Date(),
  }: {
    listingId: string;
    status: ListingStatus;
    at?: Date;
  }): IResult<boolean> {
    if (status !== ListingStatus.PUBLISHED) return Result.fail(new ListingNotPublished(listingId, status));
    if (this.#saved.some(each => each.listingId === listingId)) return Result.ok(false);

    this.#saved.push({ listingId, savedAt: at });
    this.record(ListingFavouritedEvent.set({ travellerId: this.#travellerId.value, listingId }));
    return Result.ok(true);
  }

  /** Removes a listing from the list. It answers whether the list changed; a listing not saved changes nothing. */
  unfavourite(listingId: string): boolean {
    const before = this.#saved.length;
    this.#saved = this.#saved.filter(each => each.listingId !== listingId);
    if (this.#saved.length === before) return false;

    this.record(ListingUnfavouritedEvent.set({ travellerId: this.#travellerId.value, listingId }));
    return true;
  }

  /** Empties the list when its traveller closes their account (ADR 52). Records nothing: forgetting is not a fact of the list. */
  forget(): void {
    this.#saved = [];
  }

  toSnapshot(): FavouriteSnapshot {
    return {
      id: this._id.value,
      travellerId: this.#travellerId.value,
      listings: this.#saved.map(each => ({ listingId: each.listingId, savedAt: each.savedAt.toISOString() })),
      version: this.version,
    };
  }
}
