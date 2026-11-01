import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ListingDescription } from './ListingDescription';
import {
  ListingIsArchived,
  ListingCannotBePublished,
  ListingCannotBeSuspended,
  NotYourListing,
} from './ListingExceptions';
import {
  ListingArchivedEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingPublishedEvent,
  ListingSuspendedEvent,
} from './ListingEvents';
import { ListingStatus } from './ListingStatus';

export interface ListingSnapshot {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  status: string;
  /** The moment the listing was first published; a second publication keeps it. */
  firstPublishedAt: string | null;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  version: number;
}

/**
 * A listing: a place a host lets, and where it is in its life. The rules are the aggregate's: only its
 * host changes it, and its state moves only draft → published, published ⇄ suspended, and any state →
 * archived. A refused change is a failed Result; the description it holds was validated when it was made.
 */
export class Listing extends AggregateRoot {
  readonly #hostId: Id;
  #description: ListingDescription;
  #status: ListingStatus;
  #firstPublishedAt: Date | null;

  private constructor(
    id: Id,
    hostId: Id,
    description: ListingDescription,
    status: ListingStatus,
    firstPublishedAt: Date | null,
    version: number,
  ) {
    super(id, version);
    this.#hostId = hostId;
    this.#description = description;
    this.#status = status;
    this.#firstPublishedAt = firstPublishedAt;
  }

  /** A new listing is a draft. It records that a host drafted it. */
  static create({ hostId, description }: { hostId: Id; description: ListingDescription }): Listing {
    const listing = new Listing(Id.generate(), hostId, description, ListingStatus.DRAFT, null, 0);
    listing.record(ListingDraftedEvent.set({ listingId: listing._id.value, hostId: hostId.value }));
    return listing;
  }

  /** Rebuilds a listing from storage. It records nothing: a stored listing is not a new fact. */
  static fromSnapshot(snapshot: ListingSnapshot): Listing {
    const description = ListingDescription.create({
      title: snapshot.title,
      city: snapshot.city,
      capacity: snapshot.capacity,
      nightlyPrice: snapshot.nightlyPrice,
      cleaningFee: snapshot.cleaningFee,
      cancellationPolicy: snapshot.cancellationPolicy,
    });
    if (description.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid description`);
    const status = Object.values(ListingStatus).find(each => each === snapshot.status);
    if (!status) throw new Error(`Listing ${snapshot.id} holds an unknown status`);

    return new Listing(
      new Id(snapshot.id),
      new Id(snapshot.hostId),
      description.data,
      status,
      snapshot.firstPublishedAt ? new Date(snapshot.firstPublishedAt) : null,
      snapshot.version,
    );
  }

  get hostId(): Id {
    return this.#hostId;
  }

  get description(): ListingDescription {
    return this.#description;
  }

  get status(): ListingStatus {
    return this.#status;
  }

  get firstPublishedAt(): Date | null {
    return this.#firstPublishedAt;
  }

  /** The host replaces the description, at any time until the listing is archived. */
  describe(by: Id, description: ListingDescription): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#description = description;
    this.record(ListingDescribedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** A draft or a suspended listing becomes bookable. Publishing again keeps the first moment it was published. */
  publish(by: Id, at: Date = new Date()): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status !== ListingStatus.DRAFT && this.#status !== ListingStatus.SUSPENDED) {
      return Result.fail(new ListingCannotBePublished(this.#status));
    }

    this.#status = ListingStatus.PUBLISHED;
    this.#firstPublishedAt ??= at;
    this.record(ListingPublishedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** A published listing stops being bookable until its host publishes it again. */
  suspend(by: Id): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status !== ListingStatus.PUBLISHED) return Result.fail(new ListingCannotBeSuspended(this.#status));

    this.#status = ListingStatus.SUSPENDED;
    this.record(ListingSuspendedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** Archiving is possible from any state, and an archived listing changes no more. */
  archive(by: Id): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#status = ListingStatus.ARCHIVED;
    this.record(ListingArchivedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  toSnapshot(): ListingSnapshot {
    const { title, city, capacity, nightlyPrice, cleaningFee, cancellationPolicy } = this.#description.value;
    return {
      id: this._id.value,
      hostId: this.#hostId.value,
      title,
      city,
      capacity,
      nightlyPrice,
      cleaningFee,
      cancellationPolicy,
      status: this.#status,
      firstPublishedAt: this.#firstPublishedAt?.toISOString() ?? null,
      version: this.version,
    };
  }

  private ownedBy(by: Id): IResult<undefined> {
    return this.#hostId.equals(by) ? Result.ok() : Result.fail(new NotYourListing());
  }
}
