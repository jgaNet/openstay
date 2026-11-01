import { AggregateRoot, Id } from '@Architecture/Domain';

import { OrganisationSnapshot } from '@Contexts/Accounts/Domain/Organisation/DTOs';
import { OrganisationName } from '@Contexts/Accounts/Domain/Organisation/OrganisationName';
import { OrganisationCreatedEvent } from '@Contexts/Accounts/Domain/Organisation/Events/OrganisationEvents';

/**
 * An organisation: a company a host lets places as, with the host who created it as its owner. The listings it holds
 * are Listings' fact, kept here as a read model of what Listings tells it (docs/adr/0024-organisations-and-the-listings-they-hold.md).
 */
export class Organisation extends AggregateRoot {
  readonly #name: OrganisationName;
  readonly #ownerId: string;
  readonly #createdAt: Date;
  #listingIds: string[];

  private constructor({
    id,
    version,
    name,
    ownerId,
    createdAt,
    listingIds,
  }: {
    id: Id;
    version: number;
    name: OrganisationName;
    ownerId: string;
    createdAt: Date;
    listingIds: string[];
  }) {
    super(id, version);
    this.#name = name;
    this.#ownerId = ownerId;
    this.#createdAt = createdAt;
    this.#listingIds = listingIds;
  }

  /** A new organisation, registered: its Id is generated here, and its creation is recorded with its owner. */
  static register({
    ownerId,
    name,
    at = new Date(),
  }: {
    ownerId: string;
    name: OrganisationName;
    at?: Date;
  }): Organisation {
    const organisation = new Organisation({
      id: Id.generate(),
      version: 0,
      name,
      ownerId,
      createdAt: at,
      listingIds: [],
    });
    organisation.record(OrganisationCreatedEvent.set({ organisationId: organisation._id.value, ownerId }));
    return organisation;
  }

  /** Rebuilds an organisation from storage. Records nothing; corrupted data is a programming error, so it throws. */
  static fromSnapshot(snapshot: OrganisationSnapshot): Organisation {
    const name = OrganisationName.from(snapshot.name);
    if (name.isFailure()) throw new Error(`The stored organisation ${snapshot.id} is corrupted`);

    return new Organisation({
      id: new Id(snapshot.id),
      version: snapshot.version,
      name: name.data,
      ownerId: snapshot.ownerId,
      createdAt: new Date(snapshot.createdAt),
      listingIds: [...snapshot.listingIds],
    });
  }

  toSnapshot(): OrganisationSnapshot {
    return {
      id: this._id.value,
      name: this.#name.value,
      ownerId: this.#ownerId,
      createdAt: this.#createdAt.toISOString(),
      listingIds: [...this.#listingIds],
      version: this.version,
    };
  }

  /**
   * Holds a listing Listings says was moved into this organisation. A listing already held is held once. It records
   * nothing: the fact is Listings', and this is the copy of it that screens read.
   */
  attachListing(listingId: string): void {
    if (!this.#listingIds.includes(listingId)) this.#listingIds.push(listingId);
  }
}
