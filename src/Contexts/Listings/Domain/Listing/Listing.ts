import { AggregateRoot, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { ListingSnapshot } from '@Contexts/Listings/Domain/Listing/DTOs';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import {
  ListingAlreadyPublished,
  ListingAlreadyInOrganisation,
  ListingIsArchived,
  ListingNotPublished,
  ListingNotYours,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { StayLimits } from '@Contexts/Listings/Domain/Listing/StayLimits';
import { TouristTax } from '@Contexts/Listings/Domain/Listing/TouristTax';
import { Discounts } from '@Contexts/Listings/Domain/Listing/Discounts';
import { BookingWindow } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDays } from '@Contexts/Listings/Domain/Listing/ArrivalDays';
import { BookingMode } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { OrganisationAccess, seenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import {
  ListingArchivedEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingPublishedEvent,
  ListingSuspendedEvent,
} from '@Contexts/Listings/Domain/Listing/Events/ListingEvents';
import { BookingModeSetEvent } from '@Contexts/Listings/Domain/Listing/Events/BookingModeSetEvent';
import { DiscountsSetEvent } from '@Contexts/Listings/Domain/Listing/Events/DiscountsSetEvent';
import { BookingWindowSetEvent } from '@Contexts/Listings/Domain/Listing/Events/BookingWindowSetEvent';
import { ArrivalDaysSetEvent } from '@Contexts/Listings/Domain/Listing/Events/ArrivalDaysSetEvent';
import { StayLimitsSetEvent } from '@Contexts/Listings/Domain/Listing/Events/StayLimitsSetEvent';
import { TouristTaxDeclaredEvent } from '@Contexts/Listings/Domain/Listing/Events/TouristTaxDeclaredEvent';
import { AmenitiesDeclaredEvent } from '@Contexts/Listings/Domain/Listing/Events/AmenitiesDeclaredEvent';
import { HouseRulesDeclaredEvent } from '@Contexts/Listings/Domain/Listing/Events/HouseRulesDeclaredEvent';
import { Amenities } from '@Contexts/Listings/Domain/Listing/Amenities';
import { HouseRules, HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { Location } from '@Contexts/Listings/Domain/Listing/Location';
import { ListingLocatedEvent } from '@Contexts/Listings/Domain/Listing/Events/ListingLocatedEvent';
import { NightSpan } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { Season, withSeason, withoutNights } from '@Contexts/Listings/Domain/Listing/Season';
import { ListingMovedToOrganisationEvent } from '@Contexts/Listings/Domain/Listing/Events/OrganisationEvents';
import {
  SeasonalPriceSetEvent,
  SeasonalPricesClearedEvent,
} from '@Contexts/Listings/Domain/Listing/Events/SeasonalPriceEvents';

/**
 * A listing: one place a host lets, with its description, its state, the stay limits it takes, how its bookings are
 * confirmed and the host it belongs to. Only its host changes it, and an archived one changes no more. The first
 * moment it was published is kept, whatever happens after, since search orders by it.
 */
export class Listing extends AggregateRoot {
  readonly #hostId: string;
  readonly #createdAt: Date;
  #description: ListingDescription;
  #status: ListingStatus;
  #firstPublishedAt: Date | undefined;
  #stayLimits: StayLimits;
  #touristTax: TouristTax;
  #bookingMode: BookingMode;
  #amenities: Amenities;
  #houseRules: HouseRules;
  #location: Location | undefined;
  #seasons: Season[];
  #discounts: Discounts;
  #bookingWindow: BookingWindow;
  #arrivalDays: ArrivalDays;
  #organisationId: string | undefined;

  private constructor({
    id,
    version,
    hostId,
    description,
    status,
    createdAt,
    firstPublishedAt,
    stayLimits,
    touristTax,
    bookingMode,
    amenities,
    houseRules,
    location,
    seasons,
    discounts,
    bookingWindow,
    arrivalDays,
    organisationId,
  }: {
    id: Id;
    version: number;
    hostId: string;
    description: ListingDescription;
    status: ListingStatus;
    createdAt: Date;
    firstPublishedAt: Date | undefined;
    stayLimits: StayLimits;
    touristTax: TouristTax;
    bookingMode: BookingMode;
    amenities: Amenities;
    houseRules: HouseRules;
    location: Location | undefined;
    seasons: Season[];
    discounts: Discounts;
    bookingWindow: BookingWindow;
    arrivalDays: ArrivalDays;
    organisationId: string | undefined;
  }) {
    super(id, version);
    this.#hostId = hostId;
    this.#description = description;
    this.#status = status;
    this.#createdAt = createdAt;
    this.#firstPublishedAt = firstPublishedAt;
    this.#stayLimits = stayLimits;
    this.#touristTax = touristTax;
    this.#bookingMode = bookingMode;
    this.#amenities = amenities;
    this.#houseRules = houseRules;
    this.#location = location;
    this.#seasons = seasons;
    this.#discounts = discounts;
    this.#bookingWindow = bookingWindow;
    this.#arrivalDays = arrivalDays;
    this.#organisationId = organisationId;
  }

  /** A new draft: its Id is generated here, its creation is recorded. `at` is the moment it is made. */
  static create({
    hostId,
    description,
    at = new Date(),
  }: {
    hostId: string;
    description: ListingDescription;
    at?: Date;
  }): Listing {
    const listing = new Listing({
      id: Id.generate(),
      version: 0,
      hostId,
      description,
      status: ListingStatus.DRAFT,
      createdAt: at,
      firstPublishedAt: undefined,
      stayLimits: StayLimits.defaults(),
      touristTax: TouristTax.none(),
      bookingMode: BookingMode.instant(),
      amenities: Amenities.none(),
      houseRules: HouseRules.defaults(),
      location: undefined,
      seasons: [],
      discounts: Discounts.none(),
      bookingWindow: BookingWindow.defaults(),
      arrivalDays: ArrivalDays.defaults(),
      organisationId: undefined,
    });
    listing.record(ListingDraftedEvent.set({ listingId: listing.id.value, hostId }));
    return listing;
  }

  /** Rebuilds a listing from storage. Records nothing; corrupted data is a programming error, so it throws. */
  static fromSnapshot(snapshot: ListingSnapshot): Listing {
    const description = ListingDescription.from(snapshot);
    const stayLimits = StayLimits.from({ minNights: snapshot.minNights, maxNights: snapshot.maxNights });
    const touristTax = TouristTax.from({ perGuestPerNight: snapshot.touristTax });
    const bookingMode = BookingMode.from(snapshot.bookingMode);
    const amenities = Amenities.from(snapshot.amenities);
    const houseRules = HouseRules.from(snapshot.houseRules);
    const seasons = snapshot.seasons.map(season => Season.from(season));
    const discounts = Discounts.from(snapshot.discounts);
    const bookingWindow = BookingWindow.from(snapshot.bookingWindow);
    const arrivalDays = ArrivalDays.from(snapshot.arrivalDays);
    // A listing is placed by both of its coordinates, or by neither: one of them alone is corrupted data.
    const location =
      snapshot.latitude === null && snapshot.longitude === null
        ? undefined
        : Location.from({ latitude: snapshot.latitude ?? NaN, longitude: snapshot.longitude ?? NaN });
    const known: string[] = Object.values(ListingStatus);
    if (
      description.isFailure() ||
      stayLimits.isFailure() ||
      touristTax.isFailure() ||
      bookingMode.isFailure() ||
      amenities.isFailure() ||
      houseRules.isFailure() ||
      seasons.some(season => season.isFailure()) ||
      discounts.isFailure() ||
      bookingWindow.isFailure() ||
      arrivalDays.isFailure() ||
      location?.isFailure() ||
      !known.includes(snapshot.status)
    ) {
      throw new Error(`The stored listing ${snapshot.id} is corrupted`);
    }
    return new Listing({
      id: new Id(snapshot.id),
      version: snapshot.version,
      hostId: snapshot.hostId,
      description: description.data,
      status: snapshot.status,
      createdAt: new Date(snapshot.createdAt),
      firstPublishedAt: snapshot.firstPublishedAt ? new Date(snapshot.firstPublishedAt) : undefined,
      stayLimits: stayLimits.data,
      touristTax: touristTax.data,
      bookingMode: bookingMode.data,
      amenities: amenities.data,
      houseRules: houseRules.data,
      location: location?.data,
      seasons: seasons.flatMap(season => (season.isFailure() ? [] : [season.data])),
      discounts: discounts.data,
      bookingWindow: bookingWindow.data,
      arrivalDays: arrivalDays.data,
      organisationId: snapshot.organisationId ?? undefined,
    });
  }

  toSnapshot(): ListingSnapshot {
    const { title, city, capacity, nightlyPrice, cleaningFee, cancellationPolicy } = this.#description.value;
    return {
      id: this.id.value,
      hostId: this.#hostId,
      title,
      city,
      capacity,
      nightlyPrice,
      cleaningFee,
      cancellationPolicy,
      status: this.#status,
      createdAt: this.#createdAt.toISOString(),
      firstPublishedAt: this.#firstPublishedAt?.toISOString() ?? null,
      minNights: this.#stayLimits.minNights,
      maxNights: this.#stayLimits.maxNights,
      touristTax: this.#touristTax.perGuestPerNight,
      bookingMode: this.#bookingMode.mode,
      amenities: this.#amenities.names,
      houseRules: this.#houseRules.fields,
      latitude: this.#location?.latitude ?? null,
      longitude: this.#location?.longitude ?? null,
      seasons: this.#seasons.map(season => ({
        from: season.from,
        to: season.to,
        nightlyPrice: season.nightlyPrice,
      })),
      discounts: { weeklyPercent: this.#discounts.weeklyPercent, monthlyPercent: this.#discounts.monthlyPercent },
      bookingWindow: {
        minNoticeDays: this.#bookingWindow.minNoticeDays,
        maxAdvanceDays: this.#bookingWindow.maxAdvanceDays,
      },
      arrivalDays: {
        checkInDays: this.#arrivalDays.checkInDays,
        checkOutDays: this.#arrivalDays.checkOutDays,
      },
      organisationId: this.#organisationId ?? null,
      version: this.version,
    };
  }

  /**
   * Only its host changes a listing. A caller who does not see it at all is told it does not exist;
   * one who sees it but is not its host is refused as not theirs.
   */
  authorize(callerId: string, access: OrganisationAccess | undefined): IResult {
    const memberOf = access !== undefined && this.#organisationId !== undefined ? [this.#organisationId] : [];
    const seen = seenBy(
      { hostId: this.#hostId, status: this.#status, organisationId: this.#organisationId },
      { id: callerId, memberOf },
    );
    if (!seen) return Result.fail(new NotFoundException('Listings', 'Listing not found', { id: this.id.value }));
    if (callerId !== this.#hostId && access !== 'manager') {
      return Result.fail(new ListingNotYours({ listingId: this.id.value }));
    }
    return Result.ok();
  }

  /** Whether the account is the host of this listing: the one who may move it into an organisation. */
  isHostedBy(callerId: string): boolean {
    return callerId === this.#hostId;
  }

  /**
   * The host moves the listing into an organisation of which they are the owner, at any time until it is archived. A
   * listing belongs to one organisation at most: one already in an organisation is refused, and it stays its host's.
   */
  moveToOrganisation(organisationId: string): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();
    if (this.#organisationId !== undefined) {
      return Result.fail(
        new ListingAlreadyInOrganisation({ listingId: this.id.value, organisationId: this.#organisationId }),
      );
    }

    this.#organisationId = organisationId;
    this.record(ListingMovedToOrganisationEvent.set({ ...this.fact(), organisationId }));
    return Result.ok();
  }

  /** Replaces the description, at any time until the listing is archived. */
  describe(description: ListingDescription): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#description = description;
    this.record(ListingDescribedEvent.set(this.fact()));
    return Result.ok();
  }

  /** The host sets the shortest and the longest stay the listing takes, at any time until it is archived. */
  setStayLimits(stayLimits: StayLimits): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#stayLimits = stayLimits;
    this.record(
      StayLimitsSetEvent.set({
        ...this.fact(),
        minNights: stayLimits.minNights,
        maxNights: stayLimits.maxNights,
      }),
    );
    return Result.ok();
  }

  /**
   * The host sets a nightly price for a range of nights, at any time until the listing is archived. A later season
   * replaces an earlier one on the nights they share; a quote given from now on reads it.
   */
  setSeasonalPrice(season: Season): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#seasons = withSeason(this.#seasons, season);
    this.record(
      SeasonalPriceSetEvent.set({
        ...this.fact(),
        from: season.from,
        to: season.to,
        nightlyPrice: season.nightlyPrice,
      }),
    );
    return Result.ok();
  }

  /** The host clears a range of nights: those nights go back to the listing's nightly price, until it is archived. */
  clearSeasonalPrices(span: NightSpan): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#seasons = withoutNights(this.#seasons, span);
    this.record(SeasonalPricesClearedEvent.set({ ...this.fact(), from: span.from, to: span.to }));
    return Result.ok();
  }

  /**
   * The host places the listing on the map, at any time until it is archived. A new place replaces the one it had:
   * the listing has one location at a time, and an area search reads only that one.
   */
  locate(location: Location): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#location = location;
    this.record(
      ListingLocatedEvent.set({
        ...this.fact(),
        latitude: location.latitude,
        longitude: location.longitude,
      }),
    );
    return Result.ok();
  }

  /**
   * The host chooses how the listing's bookings are confirmed, at any time until it is archived. Only bookings made
   * from now on read it: a request already made stays a request.
   */
  setBookingMode(bookingMode: BookingMode): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#bookingMode = bookingMode;
    this.record(BookingModeSetEvent.set({ ...this.fact(), mode: bookingMode.mode }));
    return Result.ok();
  }

  /**
   * The host sets the weekly and the monthly discount, at any time until the listing is archived. A quote given from
   * now on reads them; a quote or a booking already made keeps the discounts it was given.
   */
  setDiscounts(discounts: Discounts): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#discounts = discounts;
    this.record(
      DiscountsSetEvent.set({
        ...this.fact(),
        weeklyPercent: discounts.weeklyPercent,
        monthlyPercent: discounts.monthlyPercent,
      }),
    );
    return Result.ok();
  }

  /**
   * The host sets how soon, and how far ahead, a stay may start, at any time until the listing is archived. A quote
   * given from now on reads it; a quote or a booking already made keeps the window it was given with.
   */
  setBookingWindow(bookingWindow: BookingWindow): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#bookingWindow = bookingWindow;
    this.record(
      BookingWindowSetEvent.set({
        ...this.fact(),
        minNoticeDays: bookingWindow.minNoticeDays,
        maxAdvanceDays: bookingWindow.maxAdvanceDays,
      }),
    );
    return Result.ok();
  }

  /**
   * The host sets on which weekdays a stay may start and on which it may end, at any time until the listing is archived.
   * A quote given from now on reads them; a quote or a booking already made keeps the days it was given with.
   */
  setArrivalDays(arrivalDays: ArrivalDays): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#arrivalDays = arrivalDays;
    this.record(
      ArrivalDaysSetEvent.set({
        ...this.fact(),
        checkInDays: arrivalDays.checkInDays,
        checkOutDays: arrivalDays.checkOutDays,
      }),
    );
    return Result.ok();
  }

  /** The host declares the tourist tax per guest and per night, at any time until the listing is archived. */
  declareTouristTax(touristTax: TouristTax): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#touristTax = touristTax;
    this.record(TouristTaxDeclaredEvent.set({ ...this.fact(), perGuestPerNight: touristTax.perGuestPerNight }));
    return Result.ok();
  }

  /** The host declares the amenities of the listing: the whole set replaces the one before, at any time until archived. */
  declareAmenities(amenities: Amenities): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#amenities = amenities;
    this.record(AmenitiesDeclaredEvent.set({ ...this.fact(), amenities: amenities.names }));
    return Result.ok();
  }

  /**
   * The host declares the house rules of the listing, at any time until it is archived. A quote given from now on
   * shows them; a quote or a booking already made keeps the rules it was given.
   */
  declareHouseRules(houseRules: HouseRules): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#houseRules = houseRules;
    const rules: HouseRulesFields = houseRules.fields;
    this.record(HouseRulesDeclaredEvent.set({ ...this.fact(), ...rules }));
    return Result.ok();
  }

  /** A draft, or a suspended listing, is published: it can be found and booked. `at` is the moment it is. */
  publish(at: Date = new Date()): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();
    if (this.#status === ListingStatus.PUBLISHED) {
      return Result.fail(new ListingAlreadyPublished({ listingId: this.id.value }));
    }

    this.#status = ListingStatus.PUBLISHED;
    this.#firstPublishedAt ??= at;
    this.record(ListingPublishedEvent.set(this.fact()));
    return Result.ok();
  }

  /** A published listing is suspended: nobody books it until it is published again. */
  suspend(): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();
    if (this.#status !== ListingStatus.PUBLISHED) {
      return Result.fail(new ListingNotPublished({ listingId: this.id.value }));
    }

    this.#status = ListingStatus.SUSPENDED;
    this.record(ListingSuspendedEvent.set(this.fact()));
    return Result.ok();
  }

  /** A listing is archived from any state, once. */
  archive(): IResult {
    if (this.#status === ListingStatus.ARCHIVED) return this.refuseArchived();

    this.#status = ListingStatus.ARCHIVED;
    this.record(ListingArchivedEvent.set(this.fact()));
    return Result.ok();
  }

  get id(): Id {
    return this._id;
  }

  get hostId(): string {
    return this.#hostId;
  }

  /** The organisation the listing belongs to, or undefined while its host keeps it alone. */
  get organisationId(): string | undefined {
    return this.#organisationId;
  }

  get description(): ListingDescription {
    return this.#description;
  }

  get status(): ListingStatus {
    return this.#status;
  }

  /** Where the listing is on the map, or undefined until its host places it. */
  get location(): Location | undefined {
    return this.#location;
  }

  /** The seasons of the listing, in date order: a range of nights, each with its own nightly price. */
  get seasons(): readonly Season[] {
    return this.#seasons;
  }

  get stayLimits(): StayLimits {
    return this.#stayLimits;
  }

  /** The discounts for a weekly and for a monthly stay: both zero until the host sets them. */
  get discounts(): Discounts {
    return this.#discounts;
  }

  /** How soon, and how far ahead, a stay may start: 0 days of notice and 365 days ahead until the host sets them. */
  get bookingWindow(): BookingWindow {
    return this.#bookingWindow;
  }

  /** The weekdays a stay may start on and may end on: every day until the host sets them. */
  get arrivalDays(): ArrivalDays {
    return this.#arrivalDays;
  }

  get touristTax(): TouristTax {
    return this.#touristTax;
  }

  get bookingMode(): BookingMode {
    return this.#bookingMode;
  }

  get amenities(): Amenities {
    return this.#amenities;
  }

  get houseRules(): HouseRules {
    return this.#houseRules;
  }

  private fact(): { listingId: string; hostId: string } {
    return { listingId: this.id.value, hostId: this.#hostId };
  }

  private refuseArchived(): IResult {
    return Result.fail(new ListingIsArchived({ listingId: this.id.value }));
  }
}
