import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ListingDescription, ListingFields } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { StayLimits, StayLimitsFields } from '@Contexts/Listings/Domain/Listing/StayLimits';
import { TouristTax } from '@Contexts/Listings/Domain/Listing/TouristTax';
import { Amenities } from '@Contexts/Listings/Domain/Listing/Amenities';
import { HouseRules, HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { Location, LocationFields } from '@Contexts/Listings/Domain/Listing/Location';
import { NightSpan } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { SeasonalPrices, SeasonFields } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';
import { Discounts, DiscountsFields } from '@Contexts/Listings/Domain/Listing/Discounts';
import { BookingWindow, BookingWindowFields } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDays, ArrivalDaysFields } from '@Contexts/Listings/Domain/Listing/ArrivalDays';
import {
  InvalidBookingMode,
  ListingAlreadyInOrganisation,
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
  ArrivalDaysSetEvent,
  BookingWindowSetEvent,
  DiscountsSetEvent,
  HouseRulesDeclaredEvent,
  ListingArchivedEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingLocatedEvent,
  ListingMovedToOrganisationEvent,
  ListingPublishedEvent,
  ListingSuspendedEvent,
  SeasonalPriceSetEvent,
  SeasonalPricesClearedEvent,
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
  /** The seasons whose nights are priced apart from the nightly price, in date order. */
  seasonalPrices: SeasonFields[];
  /** The weekly and the monthly discount, in whole percentages: both 0 until the host sets them (ADR 20). */
  discounts: DiscountsFields;
  /** How soon and how far ahead a stay may start, in days: 0 and 365 until the host sets them (ADR 21). */
  bookingWindow: BookingWindowFields;
  /** The days a stay may start on and end on, each a list of weekdays: every day until the host sets them (ADR 22). */
  arrivalDays: ArrivalDaysFields;
  /** The organisation the listing was moved into, or null while it is in none (ADR 27). */
  organisationId: string | null;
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
  seasonalPrices: SeasonalPrices;
  discounts: Discounts;
  bookingWindow: BookingWindow;
  arrivalDays: ArrivalDays;
  organisationId: string | null;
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
  #seasonalPrices: SeasonalPrices;
  #discounts: Discounts;
  #bookingWindow: BookingWindow;
  #arrivalDays: ArrivalDays;
  #organisationId: string | null;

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
    this.#seasonalPrices = state.seasonalPrices;
    this.#discounts = state.discounts;
    this.#bookingWindow = state.bookingWindow;
    this.#arrivalDays = state.arrivalDays;
    this.#organisationId = state.organisationId;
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
      seasonalPrices: SeasonalPrices.none(),
      discounts: Discounts.defaults(),
      bookingWindow: BookingWindow.defaults(),
      arrivalDays: ArrivalDays.defaults(),
      organisationId: null,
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

    const seasonalPrices = SeasonalPrices.create(snapshot.seasonalPrices);
    if (seasonalPrices.isFailure()) throw new Error(`Corrupted seasonal prices of listing ${snapshot.id}`);

    const discounts = Discounts.create(snapshot.discounts);
    if (discounts.isFailure()) throw new Error(`Corrupted discounts of listing ${snapshot.id}`);

    const bookingWindow = BookingWindow.create(snapshot.bookingWindow);
    if (bookingWindow.isFailure()) throw new Error(`Corrupted booking window of listing ${snapshot.id}`);

    const arrivalDays = ArrivalDays.create(snapshot.arrivalDays);
    if (arrivalDays.isFailure()) throw new Error(`Corrupted arrival days of listing ${snapshot.id}`);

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
      seasonalPrices: seasonalPrices.data,
      discounts: discounts.data,
      bookingWindow: bookingWindow.data,
      arrivalDays: arrivalDays.data,
      organisationId: snapshot.organisationId,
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

  /** The seasons the host priced, in date order: none until the host sets one. */
  get seasonalPrices(): SeasonFields[] {
    return this.#seasonalPrices.details;
  }

  /** The weekly and the monthly discount of the listing, in whole percentages: both 0 until the host sets them (ADR 20). */
  get discounts(): DiscountsFields {
    return this.#discounts.details;
  }

  /** The notice a stay needs and how far ahead it may start, in days (ADR 21). */
  get bookingWindow(): BookingWindowFields {
    return this.#bookingWindow.details;
  }

  /** The days a stay may start on and end on, in the order monday … sunday: every day until the host sets them (ADR 22). */
  /** The organisation this listing is in, or null while it is in none. */
  get organisationId(): string | null {
    return this.#organisationId;
  }

  get arrivalDays(): ArrivalDaysFields {
    return this.#arrivalDays.details;
  }

  /**
   * Sets the days a stay may start on and end on, at any time until the listing is archived. A quote given before keeps
   * the days it was given with (ADR 22).
   */
  setArrivalDays({
    actorId,
    actsForHost = false,
    arrivalDays,
  }: {
    actorId: string;
    actsForHost?: boolean;
    arrivalDays: ArrivalDays;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#arrivalDays = arrivalDays;
    this.record(ArrivalDaysSetEvent.set({ ...this.fact(), ...arrivalDays.details }));
    return Result.ok();
  }

  /**
   * Sets how soon and how far ahead a stay may start, at any time until the listing is archived. A quote given before keeps
   * the window it was given with (ADR 21).
   */
  setBookingWindow({
    actorId,
    actsForHost = false,
    window,
  }: {
    actorId: string;
    actsForHost?: boolean;
    window: BookingWindow;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#bookingWindow = window;
    this.record(BookingWindowSetEvent.set({ ...this.fact(), ...window.details }));
    return Result.ok();
  }

  /**
   * Sets the weekly and the monthly discount, at any time until the listing is archived. A quote given before keeps the
   * discount it was given with (ADR 20).
   */
  setDiscounts({
    actorId,
    actsForHost = false,
    discounts,
  }: {
    actorId: string;
    actsForHost?: boolean;
    discounts: Discounts;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#discounts = discounts;
    this.record(DiscountsSetEvent.set({ ...this.fact(), ...discounts.details }));
    return Result.ok();
  }

  /**
   * Prices the nights of a span at `nightlyPrice`, at any time until the listing is archived. A later season replaces an
   * earlier one on the nights they share. Quotes and bookings already given keep their prices (ADR 19).
   */
  setSeasonalPrice({
    actorId,
    actsForHost = false,
    span,
    nightlyPrice,
  }: {
    actorId: string;
    actsForHost?: boolean;
    span: NightSpan;
    nightlyPrice: number;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    const seasons = this.#seasonalPrices.set(span, nightlyPrice);
    if (seasons.isFailure()) return seasons;

    this.#seasonalPrices = seasons.data;
    this.record(SeasonalPriceSetEvent.set({ ...this.fact(), ...span.details, nightlyPrice }));
    return Result.ok();
  }

  /** Gives the nights of a span back to the listing's nightly price, at any time until the listing is archived. */
  clearSeasonalPrices({
    actorId,
    actsForHost = false,
    span,
  }: {
    actorId: string;
    actsForHost?: boolean;
    span: NightSpan;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#seasonalPrices = this.#seasonalPrices.clear(span);
    this.record(SeasonalPricesClearedEvent.set({ ...this.fact(), ...span.details }));
    return Result.ok();
  }

  /** Places the listing on the map, at any time until the listing is archived. A later placing replaces the earlier one. */
  locate({
    actorId,
    actsForHost = false,
    location,
  }: {
    actorId: string;
    actsForHost?: boolean;
    location: Location;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#location = location;
    this.record(ListingLocatedEvent.set({ ...this.fact(), ...location.details }));
    return Result.ok();
  }

  /** Replaces every field of the description, at any time until the listing is archived. */
  describe({
    actorId,
    actsForHost = false,
    description,
  }: {
    actorId: string;
    actsForHost?: boolean;
    description: ListingDescription;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#description = description;
    this.record(ListingDescribedEvent.set(this.fact()));
    return Result.ok();
  }

  /** Sets the shortest and the longest stay the listing takes, at any time until the listing is archived. */
  setStayLimits({
    actorId,
    actsForHost = false,
    limits,
  }: {
    actorId: string;
    actsForHost?: boolean;
    limits: StayLimits;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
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
  setBookingMode({
    actorId,
    actsForHost = false,
    mode,
  }: {
    actorId: string;
    actsForHost?: boolean;
    mode: string;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());
    if (!isBookingMode(mode)) return Result.fail(new InvalidBookingMode());

    this.#bookingMode = mode;
    this.record(BookingModeSetEvent.set({ ...this.fact(), mode }));
    return Result.ok();
  }

  /** Declares the city's tourist tax of the listing, at any time until the listing is archived. A quote given before keeps its own. */
  declareTouristTax({
    actorId,
    actsForHost = false,
    tax,
  }: {
    actorId: string;
    actsForHost?: boolean;
    tax: TouristTax;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#touristTax = tax;
    this.record(TouristTaxDeclaredEvent.set({ ...this.fact(), perGuestPerNight: tax.details.perGuestPerNight }));
    return Result.ok();
  }

  /** Replaces the whole set of amenities of the listing, at any time until the listing is archived. */
  declareAmenities({
    actorId,
    actsForHost = false,
    amenities,
  }: {
    actorId: string;
    actsForHost?: boolean;
    amenities: Amenities;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#amenities = amenities;
    this.record(AmenitiesDeclaredEvent.set({ ...this.fact(), amenities: amenities.details.amenities }));
    return Result.ok();
  }

  /** Declares the house rules of the listing, at any time until the listing is archived. A quote given before keeps its own (ADR 15). */
  declareHouseRules({
    actorId,
    actsForHost = false,
    rules,
  }: {
    actorId: string;
    actsForHost?: boolean;
    rules: HouseRules;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#houseRules = rules;
    this.record(HouseRulesDeclaredEvent.set({ ...this.fact(), ...rules.details }));
    return Result.ok();
  }

  /** A draft, or a suspended listing, becomes published: travellers can find and book it. */
  publish({
    actorId,
    actsForHost = false,
    at = new Date().toISOString(),
  }: {
    actorId: string;
    actsForHost?: boolean;
    at?: string;
  }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());
    if (this.#status === ListingStatus.PUBLISHED) return Result.fail(new ListingAlreadyPublished());

    this.#status = ListingStatus.PUBLISHED;
    this.#firstPublishedAt = this.#firstPublishedAt ?? at;
    this.record(ListingPublishedEvent.set(this.fact()));
    return Result.ok();
  }

  /** A published listing is suspended: nobody can book it until its host publishes it again. */
  suspend({ actorId, actsForHost = false }: { actorId: string; actsForHost?: boolean }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());
    if (this.#status !== ListingStatus.PUBLISHED) return Result.fail(new ListingNotPublished());

    this.#status = ListingStatus.SUSPENDED;
    this.record(ListingSuspendedEvent.set(this.fact()));
    return Result.ok();
  }

  /** Archived from any state; an archived listing changes no more. */
  archive({ actorId, actsForHost = false }: { actorId: string; actsForHost?: boolean }): IResult<unknown> {
    const owned = this.ownedBy(actorId, actsForHost);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());

    this.#status = ListingStatus.ARCHIVED;
    this.record(ListingArchivedEvent.set(this.fact()));
    return Result.ok();
  }

  /**
   * Moves the listing into an organisation, once: a listing already in one is refused, and so is one that is archived. Only its
   * host moves it. The handler asks Accounts that the caller owns the organisation before this decides the move (ADR 27).
   */
  moveToOrganisation({ actorId, organisationId }: { actorId: string; organisationId: string }): IResult<unknown> {
    const owned = this.ownedBy(actorId);
    if (owned.isFailure()) return owned;

    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingArchived());
    if (this.#organisationId !== null) return Result.fail(new ListingAlreadyInOrganisation());

    this.#organisationId = organisationId;
    this.record(ListingMovedToOrganisationEvent.set({ ...this.fact(), organisationId }));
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
      seasonalPrices: this.#seasonalPrices.details,
      discounts: { ...this.#discounts.details },
      bookingWindow: { ...this.#bookingWindow.details },
      arrivalDays: {
        ...this.#arrivalDays.details,
        checkInDays: [...this.#arrivalDays.details.checkInDays],
        checkOutDays: [...this.#arrivalDays.details.checkOutDays],
      },
      organisationId: this.#organisationId,
      version: this.version,
    };
  }

  /**
   * The host acts on the listing, and so does a manager of the organisation it is in, which the handler reads and says so as
   * `actsForHost` (ADR 28). A manager has no authority over a listing in no organisation, and the host alone moves a listing.
   */
  private ownedBy(actorId: string, actsForHost = false): IResult<unknown> {
    if (actorId === this.hostId) return Result.ok();
    return actsForHost && this.#organisationId !== null ? Result.ok() : Result.fail(new NotTheHost());
  }

  private fact() {
    return { listingId: this._id.value, hostId: this.hostId };
  }
}
