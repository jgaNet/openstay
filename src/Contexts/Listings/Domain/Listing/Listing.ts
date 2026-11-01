import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { LISTING_STATUSES, ListingSnapshot, ListingStatus } from '@Contexts/Listings/Domain/Listing/DTOs';
import { ListingDescription, ListingDescriptionValue } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import {
  CannotPublish,
  CannotSuspend,
  ListingIsArchived,
  NotTheListingHost,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import {
  ListingArchivedEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingPublishedEvent,
  ListingSuspendedEvent,
} from '@Contexts/Listings/Domain/Listing/Events/ListingEvents';

type RawDescription = { [K in keyof ListingDescriptionValue]: unknown };

/**
 * A place a host lets. It starts as a draft; the host publishes it, a published one may be suspended
 * and published again, and any may be archived, after which it changes no more. Only its host changes
 * it. Whether the drafting account is a host is a fact Accounts knows: the domain service
 * ListingDrafting asks it before it calls `draft()`.
 */
export class Listing extends AggregateRoot {
  private constructor(
    id: Id,
    readonly hostId: Id,
    private _description: ListingDescription,
    private _status: ListingStatus,
    readonly draftedAt: Date,
    private _firstPublishedAt: Date | null,
    version: number,
  ) {
    super(id, version);
  }

  get description(): ListingDescription {
    return this._description;
  }

  get status(): ListingStatus {
    return this._status;
  }

  get firstPublishedAt(): Date | null {
    return this._firstPublishedAt;
  }

  static draft({
    hostId,
    description,
    now = new Date(),
  }: {
    hostId: Id;
    description: RawDescription;
    now?: Date;
  }): IResult<Listing> {
    const valid = ListingDescription.create(description);
    if (valid.isFailure()) return valid;

    const listing = new Listing(Id.generate(), hostId, valid.data, 'draft', now, null, 0);
    listing.record(
      ListingDraftedEvent.set({
        listingId: listing._id.value,
        hostId: hostId.value,
        draftedAt: now.toISOString(),
        ...valid.data.value,
      }),
    );
    return Result.ok(listing);
  }

  /** Replaces the whole description, in any state but archived. */
  describe(description: RawDescription, by: Id): IResult<void> {
    const changeable = this.changeableBy(by);
    if (changeable.isFailure()) return changeable;
    const valid = ListingDescription.create(description);
    if (valid.isFailure()) return valid;

    this._description = valid.data;
    this.record(ListingDescribedEvent.set({ listingId: this._id.value, ...valid.data.value }));
    return Result.ok();
  }

  /** A draft or a suspended listing is published; the first time is kept. */
  publish(by: Id, now: Date = new Date()): IResult<void> {
    const changeable = this.changeableBy(by);
    if (changeable.isFailure()) return changeable;
    if (this._status !== 'draft' && this._status !== 'suspended') {
      return Result.fail(new CannotPublish(this._id.value, this._status));
    }

    this._status = 'published';
    this._firstPublishedAt ??= now;
    this.record(
      ListingPublishedEvent.set({
        listingId: this._id.value,
        hostId: this.hostId.value,
        publishedAt: now.toISOString(),
        firstPublishedAt: this._firstPublishedAt.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** Only a published listing is suspended. */
  suspend(by: Id): IResult<void> {
    const changeable = this.changeableBy(by);
    if (changeable.isFailure()) return changeable;
    if (this._status !== 'published') return Result.fail(new CannotSuspend(this._id.value, this._status));

    this._status = 'suspended';
    this.record(ListingSuspendedEvent.set({ listingId: this._id.value, hostId: this.hostId.value }));
    return Result.ok();
  }

  /** Any listing not archived yet is archived. */
  archive(by: Id): IResult<void> {
    const changeable = this.changeableBy(by);
    if (changeable.isFailure()) return changeable;

    this._status = 'archived';
    this.record(ListingArchivedEvent.set({ listingId: this._id.value, hostId: this.hostId.value }));
    return Result.ok();
  }

  private changeableBy(by: Id): IResult<void> {
    if (!by.equals(this.hostId)) return Result.fail(new NotTheListingHost(this._id.value));
    if (this._status === 'archived') return Result.fail(new ListingIsArchived(this._id.value));
    return Result.ok();
  }

  static fromSnapshot(snapshot: ListingSnapshot): Listing {
    const description = ListingDescription.create(snapshot);
    if (description.isFailure() || !snapshot.hostId || !LISTING_STATUSES.includes(snapshot.status)) {
      throw new Error(`Corrupted listing snapshot ${snapshot.id}`);
    }
    return new Listing(
      new Id(snapshot.id),
      new Id(snapshot.hostId),
      description.data,
      snapshot.status,
      new Date(snapshot.draftedAt),
      snapshot.firstPublishedAt ? new Date(snapshot.firstPublishedAt) : null,
      snapshot.version,
    );
  }

  toSnapshot(): ListingSnapshot {
    return {
      id: this._id.value,
      hostId: this.hostId.value,
      ...this._description.value,
      status: this._status,
      draftedAt: this.draftedAt.toISOString(),
      firstPublishedAt: this._firstPublishedAt?.toISOString() ?? null,
      version: this.version,
    };
  }
}
