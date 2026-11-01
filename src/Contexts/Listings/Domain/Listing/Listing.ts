import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ListingDescription, ListingFields } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { StayLimits, StayLimitsFields } from '@Contexts/Listings/Domain/Listing/StayLimits';
import {
  ListingAlreadyPublished,
  ListingArchived,
  ListingNotPublished,
  NotTheHost,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { isListingStatus, ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import {
  ListingArchivedEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingPublishedEvent,
  ListingSuspendedEvent,
  StayLimitsSetEvent,
} from '@Contexts/Listings/Domain/Listing/Events/ListingEvents';

/** What the database holds of a listing, as it was last written. */
export interface ListingSnapshot {
  id: string;
  hostId: string;
  createdAt: string;
  description: ListingFields;
  stayLimits: StayLimitsFields;
  status: string;
  firstPublishedAt: string | null;
  version: number;
}

interface ListingState {
  id: Id;
  hostId: string;
  createdAt: string;
  description: ListingDescription;
  stayLimits: StayLimits;
  status: ListingStatus;
  firstPublishedAt: string | null;
  version: number;
}

/**
 * One place a host lets: its description and its life (draft, published, suspended, archived). Only its host
 * changes it, and an archived one changes no more. The aggregate generates its own identity and records each
 * fact of its life; a refusal is a failed Result, and the handler decides what the caller is told.
 *
 * `firstPublishedAt` keeps the moment the listing was first published, which does not move when it is
 * suspended and published again. `stayLimits` are the shortest and the longest stay the listing takes.
 */
export class Listing extends AggregateRoot {
  readonly hostId: string;
  readonly createdAt: string;
  #description: ListingDescription;
  #stayLimits: StayLimits;
  #status: ListingStatus;
  #firstPublishedAt: string | null;

  private constructor(state: ListingState) {
    super(state.id, state.version);
    this.hostId = state.hostId;
    this.createdAt = state.createdAt;
    this.#description = state.description;
    this.#stayLimits = state.stayLimits;
    this.#status = state.status;
    this.#firstPublishedAt = state.firstPublishedAt;
  }

  /** A host drafts a place: a draft, recorded as drafted. The time is a parameter, so the same input gives the same listing. */
  static create({
    hostId,
    description,
    at = new Date().toISOString(),
  }: {
    hostId: string;
    description: ListingDescription;
    at?: string;
  }): IResult<Listing> {
    const listing = new Listing({
      id: Id.generate(),
      hostId,
      createdAt: at,
      description,
      stayLimits: StayLimits.defaults(),
      status: ListingStatus.DRAFT,
      firstPublishedAt: null,
      version: 0,
    });
    listing.record(ListingDraftedEvent.set({ listingId: listing._id.value, hostId }));
    return Result.ok(listing);
  }

  /** Rebuilds a listing from storage: records nothing, and corrupted storage is a programming error, not a refusal. */
  static fromSnapshot(snapshot: ListingSnapshot): Listing {
    const description = ListingDescription.create(snapshot.description);
    if (description.isFailure()) throw new Error(`Corrupted description of listing ${snapshot.id}`);

    const stayLimits = StayLimits.create(snapshot.stayLimits);
    if (stayLimits.isFailure()) throw new Error(`Corrupted stay limits of listing ${snapshot.id}`);

    if (!isListingStatus(snapshot.status)) throw new Error(`Corrupted status of listing ${snapshot.id}`);

    return new Listing({
      id: new Id(snapshot.id),
      hostId: snapshot.hostId,
      createdAt: snapshot.createdAt,
      description: description.data,
      stayLimits: stayLimits.data,
      status: snapshot.status,
      firstPublishedAt: snapshot.firstPublishedAt,
      version: snapshot.version,
    });
  }

  get description(): ListingDescription {
    return this.#description;
  }

  get status(): ListingStatus {
    return this.#status;
  }

  get firstPublishedAt(): string | null {
    return this.#firstPublishedAt;
  }

  get stayLimits(): StayLimitsFields {
    return this.#stayLimits.details;
  }

  /** Replaces every field of the description, at any time until the listing is archived. */
  describe({ actorId, description }: { actorId: string; description: ListingDescription }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#description = description;
    this.record(ListingDescribedEvent.set(this.fact()));
    return Result.ok();
  }

  /** Sets the shortest and the longest stay the listing takes, at any time until the listing is archived. */
  setStayLimits({ actorId, limits }: { actorId: string; limits: StayLimits }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#stayLimits = limits;
    this.record(StayLimitsSetEvent.set({ ...this.fact(), ...limits.details }));
    return Result.ok();
  }

  /** A draft, or a suspended listing, becomes published: travellers can find and book it. */
  publish({ actorId, at = new Date().toISOString() }: { actorId: string; at?: string }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());
    if (this.#status === ListingStatus.PUBLISHED) return Result.fail(new ListingAlreadyPublished());

    this.#status = ListingStatus.PUBLISHED;
    this.#firstPublishedAt = this.#firstPublishedAt ?? at;
    this.record(ListingPublishedEvent.set(this.fact()));
    return Result.ok();
  }

  /** A published listing is suspended: nobody can book it until its host publishes it again. */
  suspend({ actorId }: { actorId: string }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());
    if (this.#status !== ListingStatus.PUBLISHED) return Result.fail(new ListingNotPublished());

    this.#status = ListingStatus.SUSPENDED;
    this.record(ListingSuspendedEvent.set(this.fact()));
    return Result.ok();
  }

  /** Archived from any state; an archived listing changes no more. */
  archive({ actorId }: { actorId: string }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#status = ListingStatus.ARCHIVED;
    this.record(ListingArchivedEvent.set(this.fact()));
    return Result.ok();
  }

  toSnapshot(): ListingSnapshot {
    return {
      id: this._id.value,
      hostId: this.hostId,
      createdAt: this.createdAt,
      description: { ...this.#description.details },
      stayLimits: { ...this.#stayLimits.details },
      status: this.#status,
      firstPublishedAt: this.#firstPublishedAt,
      version: this.version,
    };
  }

  private ownedBy(actorId: string): IResult<unknown> {
    return actorId === this.hostId ? Result.ok() : Result.fail(new NotTheHost());
  }

  private fact() {
    return { listingId: this._id.value, hostId: this.hostId };
  }
}
