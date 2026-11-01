import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ListingDescription } from './ListingDescription';
import {
  ListingIsArchived,
  ListingCannotBePublished,
  ListingCannotBeSuspended,
  NotYourListing,
} from './ListingExceptions';
import { BookingMode } from './BookingMode';
import {
  BookingModeSetEvent,
  ListingArchivedEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingPublishedEvent,
  ListingSuspendedEvent,
  StayLimitsSetEvent,
  TouristTaxDeclaredEvent,
} from './ListingEvents';
import { ListingStatus } from './ListingStatus';
import { StayLimits } from './StayLimits';
import { TouristTax } from './TouristTax';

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
  /** The shortest and the longest stay, in nights; 1 and 365 until the host sets them. */
  minNights: number;
  maxNights: number;
  /** The tourist tax per guest and per night, in cents; 0 until the host declares it. */
  touristTax: number;
  /** How the listing is booked, `instant` or `request`; `instant` until the host sets it. */
  bookingMode: string;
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
  #stayLimits: StayLimits;
  #touristTax: TouristTax;
  #bookingMode: BookingMode;

  private constructor(
    id: Id,
    hostId: Id,
    description: ListingDescription,
    status: ListingStatus,
    firstPublishedAt: Date | null,
    stayLimits: StayLimits,
    touristTax: TouristTax,
    bookingMode: BookingMode,
    version: number,
  ) {
    super(id, version);
    this.#hostId = hostId;
    this.#description = description;
    this.#status = status;
    this.#firstPublishedAt = firstPublishedAt;
    this.#stayLimits = stayLimits;
    this.#touristTax = touristTax;
    this.#bookingMode = bookingMode;
  }

  /** A new listing is a draft. It records that a host drafted it. */
  static create({ hostId, description }: { hostId: Id; description: ListingDescription }): Listing {
    const listing = new Listing(
      Id.generate(),
      hostId,
      description,
      ListingStatus.DRAFT,
      null,
      StayLimits.unset(),
      TouristTax.unset(),
      BookingMode.unset(),
      0,
    );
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

    const stayLimits = StayLimits.create({ minNights: snapshot.minNights, maxNights: snapshot.maxNights });
    if (stayLimits.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid stay limits`);

    const touristTax = TouristTax.create(snapshot.touristTax);
    if (touristTax.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid tourist tax`);

    const bookingMode = BookingMode.create(snapshot.bookingMode);
    if (bookingMode.isFailure()) throw new Error(`Listing ${snapshot.id} holds an unknown booking mode`);

    return new Listing(
      new Id(snapshot.id),
      new Id(snapshot.hostId),
      description.data,
      status,
      snapshot.firstPublishedAt ? new Date(snapshot.firstPublishedAt) : null,
      stayLimits.data,
      touristTax.data,
      bookingMode.data,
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

  get stayLimits(): StayLimits {
    return this.#stayLimits;
  }

  get touristTax(): TouristTax {
    return this.#touristTax;
  }

  get bookingMode(): BookingMode {
    return this.#bookingMode;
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

  /** The host sets the shortest and the longest stay, at any time until the listing is archived. */
  setStayLimits(by: Id, stayLimits: StayLimits): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#stayLimits = stayLimits;
    this.record(StayLimitsSetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** The host declares the city's tourist tax, at any time until the listing is archived. A quote given before keeps its own. */
  declareTouristTax(by: Id, touristTax: TouristTax): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#touristTax = touristTax;
    this.record(TouristTaxDeclaredEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host sets how the listing is booked, at any time until the listing is archived. A request already made stays
   * a request: the mode decides how the bookings made after it are made, not those made before.
   */
  setBookingMode(by: Id, mode: BookingMode): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#bookingMode = mode;
    this.record(BookingModeSetEvent.set({ listingId: this._id.value, mode: mode.name }));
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
      minNights: this.#stayLimits.value.minNights,
      maxNights: this.#stayLimits.value.maxNights,
      touristTax: this.#touristTax.value.perGuestPerNight,
      bookingMode: this.#bookingMode.name,
      version: this.version,
    };
  }

  private ownedBy(by: Id): IResult<undefined> {
    return this.#hostId.equals(by) ? Result.ok() : Result.fail(new NotYourListing());
  }
}
