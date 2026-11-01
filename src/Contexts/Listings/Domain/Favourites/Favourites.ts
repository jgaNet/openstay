import { AggregateRoot, Id } from '@Architecture/Domain';

import { FavouritesSnapshot } from '@Contexts/Listings/Domain/Favourites/DTOs';
import {
  ListingFavouritedEvent,
  ListingUnfavouritedEvent,
} from '@Contexts/Listings/Domain/Favourites/Events/FavouriteEvents';

/**
 * One traveller's favourites: the listings it saved, each with the moment it was saved, the most recent last. Saving
 * one already saved, or removing one not saved, changes nothing and records nothing. Only the traveller changes them.
 */
export class Favourites extends AggregateRoot {
  readonly #travellerId: string;
  readonly #saved: Map<string, Date>;

  private constructor({
    id,
    version,
    travellerId,
    saved,
  }: {
    id: Id;
    version: number;
    travellerId: string;
    saved: Map<string, Date>;
  }) {
    super(id, version);
    this.#travellerId = travellerId;
    this.#saved = saved;
  }

  /** An empty list for a traveller: its Id is generated here. Nothing is recorded, an empty list is no business fact. */
  static create({ travellerId }: { travellerId: string }): Favourites {
    return new Favourites({ id: Id.generate(), version: 0, travellerId, saved: new Map() });
  }

  /** Rebuilds the favourites from storage. Records nothing. */
  static fromSnapshot(snapshot: FavouritesSnapshot): Favourites {
    const saved = new Map(snapshot.saved.map(entry => [entry.listingId, new Date(entry.savedAt)] as const));
    return new Favourites({
      id: new Id(snapshot.id),
      version: snapshot.version,
      travellerId: snapshot.travellerId,
      saved,
    });
  }

  toSnapshot(): FavouritesSnapshot {
    return {
      id: this._id.value,
      travellerId: this.#travellerId,
      version: this.version,
      saved: [...this.#saved].map(([listingId, savedAt]) => ({ listingId, savedAt: savedAt.toISOString() })),
    };
  }

  /** Saves a listing. Returns false, and changes nothing, when it is already saved. */
  saveListing(listingId: string, at: Date = new Date()): boolean {
    if (this.#saved.has(listingId)) return false;
    this.#saved.set(listingId, at);
    this.record(ListingFavouritedEvent.set({ travellerId: this.#travellerId, listingId }));
    return true;
  }

  /** Removes a listing. Returns false, and changes nothing, when it is not saved. */
  removeListing(listingId: string): boolean {
    if (!this.#saved.delete(listingId)) return false;
    this.record(ListingUnfavouritedEvent.set({ travellerId: this.#travellerId, listingId }));
    return true;
  }

  get travellerId(): string {
    return this.#travellerId;
  }
}
