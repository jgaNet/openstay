import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';

import { ArrivalDays } from './ArrivalDays';
import { ListingDescription } from './ListingDescription';
import {
  ListingAlreadyInOrganisation,
  ListingIsArchived,
  ListingCannotBePublished,
  ListingCannotBeSuspended,
  NotYourListing,
} from './ListingExceptions';
import { Amenities } from './Amenities';
import { BookingMode } from './BookingMode';
import { BookingWindow } from './BookingWindow';
import { Discounts } from './Discounts';
import { HouseRules } from './HouseRules';
import { Location } from './Location';
import {
  AmenitiesDeclaredEvent,
  BookingModeSetEvent,
  HouseRulesDeclaredEvent,
  ListingArchivedEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingLocatedEvent,
  ListingMovedToOrganisationEvent,
  ListingPublishedEvent,
  ArrivalDaysSetEvent,
  BookingWindowSetEvent,
  DiscountsSetEvent,
  ListingSuspendedEvent,
  SeasonalPriceSetEvent,
  SeasonalPricesClearedEvent,
  StayLimitsSetEvent,
  TouristTaxDeclaredEvent,
} from './ListingEvents';
import { ListingStatus } from './ListingStatus';
import { NightRange } from './NightRange';
import { PricedNight, Season, SeasonalPrices } from './SeasonalPrices';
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
  /** The amenities the host declared, in the order given; none until the host declares them. */
  amenities: string[];
  /** The house rules the host declared: pets, smoking, events, and the times of arrival and departure. */
  houseRules: {
    pets: boolean;
    smoking: boolean;
    events: boolean;
    checkInFrom: string;
    checkOutBefore: string;
  };
  /** Where the listing is on the map, in degrees; `null` until its host places it. */
  location: { latitude: number; longitude: number } | null;
  /** The nights the host priced differently from the nightly price, one price each; none until the host sets a season. */
  seasonalPrices: PricedNight[];
  /** The weekly and the monthly discounts, each a whole percentage; 0 and 0 until the host sets them. */
  discounts: { weeklyPercent: number; monthlyPercent: number };
  /** The fewest days of notice a stay needs and how many days ahead it may start; 0 and 365 until the host sets them. */
  bookingWindow: { minNoticeDays: number; maxAdvanceDays: number };
  /** The weekdays a stay may start on and may end on; every day until the host sets them. */
  arrivalDays: { checkInDays: string[]; checkOutDays: string[] };
  /** The organisation the listing belongs to, or `null` while it belongs to none: a listing belongs to one at most. */
  organisationId: string | null;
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
  #amenities: Amenities;
  #houseRules: HouseRules;
  #location: Location | null;
  #seasonalPrices: SeasonalPrices;
  #discounts: Discounts;
  #bookingWindow: BookingWindow;
  #arrivalDays: ArrivalDays;
  #organisationId: Id | null;

  private constructor(
    id: Id,
    hostId: Id,
    description: ListingDescription,
    status: ListingStatus,
    firstPublishedAt: Date | null,
    stayLimits: StayLimits,
    touristTax: TouristTax,
    bookingMode: BookingMode,
    amenities: Amenities,
    houseRules: HouseRules,
    location: Location | null,
    seasonalPrices: SeasonalPrices,
    discounts: Discounts,
    bookingWindow: BookingWindow,
    arrivalDays: ArrivalDays,
    organisationId: Id | null,
    version: number,
  ) {
    super(id, version);
    this.#organisationId = organisationId;
    this.#discounts = discounts;
    this.#bookingWindow = bookingWindow;
    this.#arrivalDays = arrivalDays;
    this.#hostId = hostId;
    this.#description = description;
    this.#status = status;
    this.#firstPublishedAt = firstPublishedAt;
    this.#stayLimits = stayLimits;
    this.#touristTax = touristTax;
    this.#bookingMode = bookingMode;
    this.#amenities = amenities;
    this.#houseRules = houseRules;
    this.#location = location;
    this.#seasonalPrices = seasonalPrices;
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
      Amenities.unset(),
      HouseRules.unset(),
      null,
      SeasonalPrices.unset(),
      Discounts.unset(),
      BookingWindow.unset(),
      ArrivalDays.unset(),
      null,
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

    const amenities = Amenities.create(snapshot.amenities);
    if (amenities.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid amenities`);

    const houseRules = HouseRules.create(snapshot.houseRules);
    if (houseRules.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid house rules`);

    const location = snapshot.location ? Location.create(snapshot.location) : null;
    if (location && location.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid location`);

    const seasonalPrices = SeasonalPrices.fromNights(snapshot.seasonalPrices);

    const discounts = Discounts.create(snapshot.discounts);
    if (discounts.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid discounts`);

    const bookingWindow = BookingWindow.create(snapshot.bookingWindow);
    if (bookingWindow.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid booking window`);

    const arrivalDays = ArrivalDays.create(snapshot.arrivalDays);
    if (arrivalDays.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid arrival days`);

    return new Listing(
      new Id(snapshot.id),
      new Id(snapshot.hostId),
      description.data,
      status,
      snapshot.firstPublishedAt ? new Date(snapshot.firstPublishedAt) : null,
      stayLimits.data,
      touristTax.data,
      bookingMode.data,
      amenities.data,
      houseRules.data,
      location ? location.data : null,
      seasonalPrices,
      discounts.data,
      bookingWindow.data,
      arrivalDays.data,
      snapshot.organisationId ? new Id(snapshot.organisationId) : null,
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

  get amenities(): Amenities {
    return this.#amenities;
  }

  get houseRules(): HouseRules {
    return this.#houseRules;
  }

  get location(): Location | null {
    return this.#location;
  }

  get seasonalPrices(): SeasonalPrices {
    return this.#seasonalPrices;
  }

  get discounts(): Discounts {
    return this.#discounts;
  }

  get bookingWindow(): BookingWindow {
    return this.#bookingWindow;
  }

  get organisationId(): Id | null {
    return this.#organisationId;
  }

  get arrivalDays(): ArrivalDays {
    return this.#arrivalDays;
  }

  /** The host places the listing on the map, or moves it, at any time until the listing is archived. */
  locate(by: ListingCaller, location: Location): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#location = location;
    this.record(ListingLocatedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** The host replaces the description, at any time until the listing is archived. */
  describe(by: ListingCaller, description: ListingDescription): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#description = description;
    this.record(ListingDescribedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** The host sets the shortest and the longest stay, at any time until the listing is archived. */
  setStayLimits(by: ListingCaller, stayLimits: StayLimits): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#stayLimits = stayLimits;
    this.record(StayLimitsSetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** The host declares the city's tourist tax, at any time until the listing is archived. A quote given before keeps its own. */
  declareTouristTax(by: ListingCaller, touristTax: TouristTax): IResult<undefined> {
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
  setBookingMode(by: ListingCaller, mode: BookingMode): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#bookingMode = mode;
    this.record(BookingModeSetEvent.set({ listingId: this._id.value, mode: mode.name }));
    return Result.ok();
  }

  /** The host declares the amenities of the listing, replacing the set before, at any time until the listing is archived. */
  declareAmenities(by: ListingCaller, amenities: Amenities): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#amenities = amenities;
    this.record(AmenitiesDeclaredEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host declares the house rules of the listing, at any time until the listing is archived. A quote given before
   * keeps the rules it showed, and so does a booking made from it.
   */
  declareHouseRules(by: ListingCaller, houseRules: HouseRules): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#houseRules = houseRules;
    this.record(HouseRulesDeclaredEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host sets a nightly price for a range of nights, at any time until the listing is archived. Each night of the
   * range takes the price, whatever price it had before: a later season replaces an earlier one on the nights they share.
   */
  setSeasonalPrice(by: ListingCaller, season: Season): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#seasonalPrices = this.#seasonalPrices.set(season);
    this.record(SeasonalPriceSetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host sets the weekly and the monthly discounts, at any time until the listing is archived. A quote given before
   * keeps the discount it showed, and so does a booking made from it.
   */
  setDiscounts(by: ListingCaller, discounts: Discounts): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#discounts = discounts;
    this.record(DiscountsSetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host sets the window a stay may start in, at any time until the listing is archived. A quote given before keeps
   * the window it was given under.
   */
  setBookingWindow(by: ListingCaller, window: BookingWindow): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#bookingWindow = window;
    this.record(BookingWindowSetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host sets the days a stay may start on and may end on, at any time until the listing is archived. A quote given
   * before keeps the days it was given under.
   */
  setArrivalDays(by: ListingCaller, days: ArrivalDays): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#arrivalDays = days;
    this.record(ArrivalDaysSetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** The host clears a range of nights, at any time until the listing is archived: those nights go back to the nightly price. */
  clearSeasonalPrices(by: ListingCaller, range: NightRange): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#seasonalPrices = this.#seasonalPrices.clear(range);
    this.record(SeasonalPricesClearedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** A draft or a suspended listing becomes bookable. Publishing again keeps the first moment it was published. */
  publish(by: ListingCaller, at: Date = new Date()): IResult<undefined> {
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
  suspend(by: ListingCaller): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status !== ListingStatus.PUBLISHED) return Result.fail(new ListingCannotBeSuspended(this.#status));

    this.#status = ListingStatus.SUSPENDED;
    this.record(ListingSuspendedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** The host moves the listing into an organisation, once: a listing belongs to one organisation at most, and an archived one changes no more. */
  moveToOrganisation(by: Id, organisationId: Id): IResult<undefined> {
    const owned = this.hostOnly(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (this.#organisationId) return Result.fail(new ListingAlreadyInOrganisation(this.#organisationId.value));

    this.#organisationId = organisationId;
    this.record(
      ListingMovedToOrganisationEvent.set({ listingId: this._id.value, organisationId: organisationId.value }),
    );
    return Result.ok();
  }

  /** Archiving is possible from any state, and an archived listing changes no more. */
  archive(by: ListingCaller): IResult<undefined> {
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
      amenities: this.#amenities.names,
      houseRules: { ...this.#houseRules.value },
      location: this.#location ? { ...this.#location.value } : null,
      seasonalPrices: this.#seasonalPrices.nights,
      discounts: {
        weeklyPercent: this.#discounts.value.weeklyPercent,
        monthlyPercent: this.#discounts.value.monthlyPercent,
      },
      bookingWindow: {
        minNoticeDays: this.#bookingWindow.value.minNoticeDays,
        maxAdvanceDays: this.#bookingWindow.value.maxAdvanceDays,
      },
      arrivalDays: {
        checkInDays: this.#arrivalDays.checkInDays,
        checkOutDays: this.#arrivalDays.checkOutDays,
      },
      organisationId: this.#organisationId?.value ?? null,
      version: this.version,
    };
  }

  /**
   * The host of the listing changes it, and so does a manager of the organisation it is in: the caller says whether it
   * manages that organisation, read when the command runs. A viewer, and anyone else, changes nothing.
   */
  private ownedBy(by: ListingCaller): IResult<undefined> {
    const actsForHost = this.#hostId.equals(by.id) || (by.managesOrganisation && this.#organisationId !== null);
    return actsForHost ? Result.ok() : Result.fail(new NotYourListing());
  }

  /** Only the host of the listing moves it into an organisation: a manager of another organisation may not. */
  private hostOnly(by: Id): IResult<undefined> {
    return this.#hostId.equals(by) ? Result.ok() : Result.fail(new NotYourListing());
  }
}
