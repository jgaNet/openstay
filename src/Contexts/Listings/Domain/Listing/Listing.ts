import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { LISTING_STATUSES, ListingSnapshot, ListingStatus } from '@Contexts/Listings/Domain/Listing/DTOs';
import { BookingMode } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { ListingDescription, ListingDescriptionValue } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import {
  CannotPublish,
  CannotSuspend,
  ListingIsArchived,
  NotTheListingHost,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { StayLimits } from '@Contexts/Listings/Domain/Listing/StayLimits';
import { TouristTax } from '@Contexts/Listings/Domain/Listing/TouristTax';
import {
  BookingModeSetEvent,
  ListingArchivedEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingPublishedEvent,
  ListingSuspendedEvent,
  StayLimitsSetEvent,
  TouristTaxDeclaredEvent,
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
    private _stayLimits: StayLimits,
    private _touristTax: TouristTax,
    private _bookingMode: BookingMode,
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

  get stayLimits(): StayLimits {
    return this._stayLimits;
  }

  get touristTax(): TouristTax {
    return this._touristTax;
  }

  get bookingMode(): BookingMode {
    return this._bookingMode;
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

    const limits = StayLimits.create(StayLimits.DEFAULT);
    if (limits.isFailure()) return limits;
    const tax = TouristTax.create(TouristTax.NONE.touristTax);
    if (tax.isFailure()) return tax;
    const mode = BookingMode.create(BookingMode.DEFAULT.bookingMode);
    if (mode.isFailure()) return mode;
    const listing = new Listing(
      Id.generate(),
      hostId,
      valid.data,
      'draft',
      now,
      null,
      limits.data,
      tax.data,
      mode.data,
      0,
    );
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

  /** The shortest and the longest stay it takes, in any state but archived; setting the same ones again is a fact too. */
  setStayLimits(limits: { minNights: unknown; maxNights: unknown }, by: Id): IResult<void> {
    const changeable = this.changeableBy(by);
    if (changeable.isFailure()) return changeable;
    const valid = StayLimits.create(limits);
    if (valid.isFailure()) return valid;

    this._stayLimits = valid.data;
    this.record(StayLimitsSetEvent.set({ listingId: this._id.value, ...valid.data.value }));
    return Result.ok();
  }

  /** The city's tourist tax, in any state but archived; declaring the same amount again is a fact too. */
  declareTouristTax(perGuestPerNight: unknown, by: Id): IResult<void> {
    const changeable = this.changeableBy(by);
    if (changeable.isFailure()) return changeable;
    const valid = TouristTax.create(perGuestPerNight);
    if (valid.isFailure()) return valid;

    this._touristTax = valid.data;
    this.record(
      TouristTaxDeclaredEvent.set({ listingId: this._id.value, perGuestPerNight: valid.data.value.touristTax }),
    );
    return Result.ok();
  }

  /**
   * How the listing is booked, `instant` or `request`, in any state but archived; setting the same mode
   * again is a fact too. A request already made stays a request: Booking reads the mode when it is booked.
   */
  setBookingMode(mode: unknown, by: Id): IResult<void> {
    const changeable = this.changeableBy(by);
    if (changeable.isFailure()) return changeable;
    const valid = BookingMode.create(mode);
    if (valid.isFailure()) return valid;

    this._bookingMode = valid.data;
    this.record(BookingModeSetEvent.set({ listingId: this._id.value, mode: valid.data.value.bookingMode }));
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
    const limits = StayLimits.create(snapshot);
    const tax = TouristTax.create(snapshot.touristTax);
    const mode = BookingMode.create(snapshot.bookingMode);
    if (
      mode.isFailure() ||
      description.isFailure() ||
      limits.isFailure() ||
      tax.isFailure() ||
      !snapshot.hostId ||
      !LISTING_STATUSES.includes(snapshot.status)
    ) {
      throw new Error(`Corrupted listing snapshot ${snapshot.id}`);
    }
    return new Listing(
      new Id(snapshot.id),
      new Id(snapshot.hostId),
      description.data,
      snapshot.status,
      new Date(snapshot.draftedAt),
      snapshot.firstPublishedAt ? new Date(snapshot.firstPublishedAt) : null,
      limits.data,
      tax.data,
      mode.data,
      snapshot.version,
    );
  }

  toSnapshot(): ListingSnapshot {
    return {
      id: this._id.value,
      hostId: this.hostId.value,
      ...this._description.value,
      ...this._stayLimits.value,
      ...this._touristTax.value,
      ...this._bookingMode.value,
      status: this._status,
      draftedAt: this.draftedAt.toISOString(),
      firstPublishedAt: this._firstPublishedAt?.toISOString() ?? null,
      version: this.version,
    };
  }
}
