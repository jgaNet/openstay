import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ListingDescription, ListingFields } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { StayLimits, StayLimitsFields } from '@Contexts/Listings/Domain/Listing/StayLimits';
import { TouristTax } from '@Contexts/Listings/Domain/Listing/TouristTax';
import { Amenities } from '@Contexts/Listings/Domain/Listing/Amenities';
import { HouseRules, HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { Location, LocationFields } from '@Contexts/Listings/Domain/Listing/Location';
import {
  InvalidBookingMode,
  ListingAlreadyPublished,
  ListingArchived,
  ListingNotPublished,
  NotTheHost,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { isListingStatus, ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { BookingMode, isBookingMode } from '@Contexts/Listings/Domain/Listing/BookingMode';
import {
  AmenitiesDeclaredEvent,
  BookingModeSetEvent,
  HouseRulesDeclaredEvent,
  ListingArchivedEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingLocatedEvent,
  ListingPublishedEvent,
  ListingSuspendedEvent,
  StayLimitsSetEvent,
  TouristTaxDeclaredEvent,
} from '@Contexts/Listings/Domain/Listing/Events/ListingEvents';

/** What the database holds of a listing, as it was last written. */
export interface ListingSnapshot {
  id: string;
  hostId: string;
  createdAt: string;
  description: ListingFields;
  stayLimits: StayLimitsFields;
  touristTax: number;
  amenities: string[];
  houseRules: HouseRulesFields;
  status: string;
  bookingMode: string;
  firstPublishedAt: string | null;
  /** Where the host placed the listing, or null until it does. */
  location: LocationFields | null;
  version: number;
}

interface ListingState {
  id: Id;
  hostId: string;
  createdAt: string;
  description: ListingDescription;
  stayLimits: StayLimits;
  touristTax: TouristTax;
  amenities: Amenities;
  houseRules: HouseRules;
  status: ListingStatus;
  bookingMode: BookingMode;
  firstPublishedAt: string | null;
  location: Location | null;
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
  #touristTax: TouristTax;
  #amenities: Amenities;
  #houseRules: HouseRules;
  #status: ListingStatus;
  #bookingMode: BookingMode;
  #firstPublishedAt: string | null;
  #location: Location | null;

  private constructor(state: ListingState) {
    super(state.id, state.version);
    this.hostId = state.hostId;
    this.createdAt = state.createdAt;
    this.#description = state.description;
    this.#stayLimits = state.stayLimits;
    this.#touristTax = state.touristTax;
    this.#amenities = state.amenities;
    this.#houseRules = state.houseRules;
    this.#status = state.status;
    this.#bookingMode = state.bookingMode;
    this.#firstPublishedAt = state.firstPublishedAt;
    this.#location = state.location;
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
      touristTax: TouristTax.defaults(),
      amenities: Amenities.defaults(),
      houseRules: HouseRules.defaults(),
      status: ListingStatus.DRAFT,
      bookingMode: BookingMode.INSTANT,
      firstPublishedAt: null,
      location: null,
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

    const touristTax = TouristTax.create({ perGuestPerNight: snapshot.touristTax });
    if (touristTax.isFailure()) throw new Error(`Corrupted tourist tax of listing ${snapshot.id}`);

    const amenities = Amenities.create({ amenities: snapshot.amenities });
    if (amenities.isFailure()) throw new Error(`Corrupted amenities of listing ${snapshot.id}`);

    const houseRules = HouseRules.create(snapshot.houseRules);
    if (houseRules.isFailure()) throw new Error(`Corrupted house rules of listing ${snapshot.id}`);

    if (!isListingStatus(snapshot.status)) throw new Error(`Corrupted status of listing ${snapshot.id}`);
    if (!isBookingMode(snapshot.bookingMode)) throw new Error(`Corrupted booking mode of listing ${snapshot.id}`);

    let location: Location | null = null;
    if (snapshot.location) {
      const placed = Location.create(snapshot.location);
      if (placed.isFailure()) throw new Error(`Corrupted location of listing ${snapshot.id}`);
      location = placed.data;
    }

    return new Listing({
      id: new Id(snapshot.id),
      hostId: snapshot.hostId,
      createdAt: snapshot.createdAt,
      description: description.data,
      stayLimits: stayLimits.data,
      touristTax: touristTax.data,
      amenities: amenities.data,
      houseRules: houseRules.data,
      status: snapshot.status,
      bookingMode: snapshot.bookingMode,
      firstPublishedAt: snapshot.firstPublishedAt,
      location,
      version: snapshot.version,
    });
  }

  get description(): ListingDescription {
    return this.#description;
  }

  /** Where the host placed the listing, or null until it does. */
  get location(): LocationFields | null {
    return this.#location?.details ?? null;
  }

  get status(): ListingStatus {
    return this.#status;
  }

  get firstPublishedAt(): string | null {
    return this.#firstPublishedAt;
  }

  /** How the bookings of the listing are confirmed: at once, or by its host. Instant until the host says otherwise (ADR 8). */
  get bookingMode(): BookingMode {
    return this.#bookingMode;
  }

  get stayLimits(): StayLimitsFields {
    return this.#stayLimits.details;
  }

  /** The city's tourist tax per guest and per night, in cents: 0 until the host declares it. */
  get touristTax(): number {
    return this.#touristTax.details.perGuestPerNight;
  }

  /** The amenities the host declared, in the order given: none until the host declares them. */
  get amenities(): string[] {
    return this.#amenities.details.amenities;
  }

  /** The house rules the host declared: nothing allowed and the default times until the host declares them. */
  get houseRules(): HouseRulesFields {
    return this.#houseRules.details;
  }

  /** Places the listing on the map, at any time until the listing is archived. A later placing replaces the earlier one. */
  locate({ actorId, location }: { actorId: string; location: Location }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#location = location;
    this.record(ListingLocatedEvent.set({ ...this.fact(), ...location.details }));
    return Result.ok();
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

  /**
   * Sets how the bookings of the listing are confirmed, at any time until the listing is archived. The mode is a value the
   * domain allows (`instant` or `request`), refused as InvalidBookingMode otherwise. A request already made stays one.
   */
  setBookingMode({ actorId, mode }: { actorId: string; mode: string }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());
    if (!isBookingMode(mode)) return Result.fail(new InvalidBookingMode());

    this.#bookingMode = mode;
    this.record(BookingModeSetEvent.set({ ...this.fact(), mode }));
    return Result.ok();
  }

  /** Declares the city's tourist tax of the listing, at any time until the listing is archived. A quote given before keeps its own. */
  declareTouristTax({ actorId, tax }: { actorId: string; tax: TouristTax }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#touristTax = tax;
    this.record(TouristTaxDeclaredEvent.set({ ...this.fact(), perGuestPerNight: tax.details.perGuestPerNight }));
    return Result.ok();
  }

  /** Replaces the whole set of amenities of the listing, at any time until the listing is archived. */
  declareAmenities({ actorId, amenities }: { actorId: string; amenities: Amenities }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#amenities = amenities;
    this.record(AmenitiesDeclaredEvent.set({ ...this.fact(), amenities: amenities.details.amenities }));
    return Result.ok();
  }

  /** Declares the house rules of the listing, at any time until the listing is archived. A quote given before keeps its own (ADR 15). */
  declareHouseRules({ actorId, rules }: { actorId: string; rules: HouseRules }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#houseRules = rules;
    this.record(HouseRulesDeclaredEvent.set({ ...this.fact(), ...rules.details }));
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
      touristTax: this.#touristTax.details.perGuestPerNight,
      amenities: [...this.#amenities.details.amenities],
      houseRules: { ...this.#houseRules.details },
      status: this.#status,
      bookingMode: this.#bookingMode,
      firstPublishedAt: this.#firstPublishedAt,
      location: this.#location ? { ...this.#location.details } : null,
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
