import { AggregateRoot, Event, Id, IResult, Result } from '@Architecture/Domain';
import { Currency, ListingCaller } from '@SharedKernel/Domain';

import { ArrivalDays } from './ArrivalDays';
import { ListingChange, listingChangeOf } from './ListingChange';
import { ListingDescription } from './ListingDescription';
import {
  ListingAlreadyInOrganisation,
  ListingAlreadyVerified,
  ListingIsArchived,
  InvalidPhotoOrder,
  PhotoNotFound,
  TooManyPhotos,
  ListingCurrencyIsCommitted,
  ListingIsSuspendedByModeration,
  ListingNotSuspendedByModeration,
  ListingCannotBePublished,
  ListingCannotBeSuspended,
  NoTextInLanguage,
  NotYourListing,
  FreeListingIsOnRequest,
  VenueIsNotFree,
  VenueIsOnRequest,
  NightlyPriceMissing,
  RegistrationNumberDoesNotMatch,
  RegistrationNumberRequired,
  VerificationDocumentMissing,
  VerificationRequestNotPending,
  VerificationRequestPending,
  InvalidPhotoUploadLink,
  PhotoUploadLinkClosed,
  PhotoUploadLinkExpired,
} from './ListingExceptions';
import { ReinstatementNote } from './ReinstatementNote';
import { VerificationNote } from './VerificationNote';
import { VerificationDocument } from './VerificationDocument';
import { VERIFICATION_DOCUMENT_KINDS, VerificationDocumentKind } from './VerificationDocumentKind';
import { VerificationDocumentFile } from './VerificationDocumentFile';
import { ListingPhoto, ListingPhotoOrigin, MAX_LISTING_PHOTOS } from './ListingPhoto';
import { ListingPhotoFile } from './ListingPhotoFile';
import { VerificationRefusalReason } from './VerificationRefusalReason';
import { SuspendedBy } from './SuspendedBy';
import { Amenities } from './Amenities';
import { Settings } from './Settings';
import { SettingCatalogue } from '@Contexts/Listings/Domain/SettingProposal/SettingCatalogue';
import {
  SettingAlreadyListed,
  SettingAlreadyProposed,
  SettingRefused,
  TooManySettingProposals,
} from '@Contexts/Listings/Domain/SettingProposal/SettingProposalExceptions';
import { SettingWording } from '@Contexts/Listings/Domain/SettingProposal/SettingWording';
import { SettingFamily, SETTING_FAMILIES } from '@SharedKernel/Domain/ListingSettings';
import { BookingMode } from './BookingMode';
import { SearchVisibility } from './SearchVisibility';
import { BookingWindow } from './BookingWindow';
import { HouseRules } from './HouseRules';
import { Location } from './Location';
import { Country } from './Country';
import { Language } from './Language';
import { ListingTranslation, checkDescriptionText } from './ListingTranslation';
import { Rooms } from './Rooms';
import {
  AmenitiesDeclaredEvent,
  SettingsDeclaredEvent,
  SettingProposedEvent,
  ProposedSettingSettledEvent,
  BookingModeSetEvent,
  FreeHostingSetEvent,
  EventVenueSetEvent,
  ListingVisibilitySetEvent,
  HouseRulesDeclaredEvent,
  ListingArchivedEvent,
  ListingCountrySetEvent,
  ListingTimeZoneSetEvent,
  ArrivalInstructionsSetEvent,
  LocalTipsSetEvent,
  ListingDefaultLanguageSetEvent,
  ListingCurrencySetEvent,
  ListingDescribedEvent,
  ListingDraftedEvent,
  ListingTranslatedEvent,
  ListingRelistedEvent,
  ListingUnlistedEvent,
  ListingLocatedEvent,
  ListingMovedToOrganisationEvent,
  ListingPublishedEvent,
  ListingPhotoAddedEvent,
  ListingPhotosReorderedEvent,
  ListingPhotoRemovedEvent,
  ArrivalDaysSetEvent,
  BookingWindowSetEvent,
  ListingReinstatedEvent,
  ListingModerationSuspensionLiftedEvent,
  ListingVerifiedEvent,
  ListingVerificationRequestedEvent,
  ListingVerificationRefusedEvent,
  VerificationDocumentSentEvent,
  VerificationDocumentsDiscardedEvent,
  ListingSuspendedByModerationEvent,
  ListingSuspendedEvent,
  RegistrationNumberSetEvent,
  StayLimitsSetEvent,
  TouristTaxDeclaredEvent,
  PhotoUploadLinkClosedEvent,
  PhotoUploadLinkOpenedEvent,
} from './ListingEvents';
import { ListingStatus } from './ListingStatus';
import { RegistrationNumber } from './RegistrationNumber';
import { FreeHosting } from './FreeHosting';
import { EventVenue } from './EventVenue';
import { CityRegistrationRule } from './CityRegistrationRule';
import { StayLimits } from './StayLimits';
import { TouristTax } from './TouristTax';
import { TimeZone, TimeZoneSource } from './TimeZone';
import { ArrivalInstructions } from './ArrivalInstructions';
import { LocalTips } from './LocalTips';

export interface ListingSnapshot {
  id: string;
  hostId: string;
  title: string;
  city: string;
  /** The ISO 3166-1 alpha-2 code of the country the listing is in; `FR` for a listing made before countries. */
  country: string;
  capacity: number;
  /** The price of a night in cents; `null` while it has none, as a free listing has none (the free-hosting storm). */
  nightlyPrice: number | null;
  cleaningFee: number;
  cancellationPolicy: string;
  status: string;
  /** Who suspended the listing, `host` or `moderation`; `null` unless its status is `suspended`. */
  suspendedBy: string | null;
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
  /** The settings the host declared (where the place is, what kind of place it is), in the order given; none until declared. */
  settings: string[];
  /** The settings the host proposed that wait for an administrator (ADR 124), in the order proposed; three at most. */
  proposedSettings: { key: string; wording: string; family: string; proposedAt: string }[];
  /** The upload link open on the listing (ADR 130): its secret and when it expires; none while closed. */
  photoUploadLink?: { secret: string; expiresAt: string } | null;
  /** The house rules the host declared: pets, smoking, events, and the times of arrival and departure. */
  houseRules: {
    pets: boolean;
    smoking: boolean;
    events: boolean;
    checkInFrom: string;
    checkOutBefore: string;
  };
  /**
   * Where the listing is on the map, in degrees, and the postal code of its address when one was given (none in a snapshot made
   * before it was kept); `null` until its host places it.
   */
  location: { latitude: number; longitude: number; postalCode?: string | null } | null;
  /** The fewest days of notice a stay needs and how many days ahead it may start; 0 and 365 until the host sets them. */
  bookingWindow: { minNoticeDays: number; maxAdvanceDays: number };
  /** The weekdays a stay may start on and may end on; every day until the host sets them. */
  arrivalDays: { checkInDays: string[]; checkOutDays: string[] };
  /** The organisation the listing belongs to, or `null` while it belongs to none: a listing belongs to one at most. */
  organisationId: string | null;
  /** When an administrator verified the listing, ISO 8601; `null` until one does, and again after a change of its address. */
  verifiedAt: string | null;
  /**
   * The documents sent for the listing's verification and not yet decided on, in the order sent; none until the host sends one
   * (feature 106). As stored: the kind and the type are validated by `fromSnapshot`.
   */
  verificationDocuments: { id: string; kind: string; name: string; type: string; size: number; sentAt: string }[];
  /** When the host asked for the verification, ISO 8601, while the request is pending; `null` otherwise. */
  verificationRequestedAt: string | null;
  /** The refusal of the last request, its reason and when, until a new request is made or the listing is verified; `null` otherwise. */
  verificationRefusal: { reason: string; at: string } | null;
  /** The registration number the host gave the listing, as given; `null` until one is set. */
  registrationNumber: string | null;
  /**
   * The photos of the listing, in the host's order, the first the cover; none until the host adds one (feature listing-photos). As
   * stored: the type and the time are validated by `fromSnapshot`.
   */
  photos: {
    id: string;
    key: string;
    url: string;
    type: string;
    size: number;
    addedAt: string;
    source?: string;
    sha256?: string;
  }[];
  /** The language the listing's own title and description are in; `en` until its host makes another the default. */
  defaultLanguage: string;
  /** The description of the listing in its default language, `''` until written: its title is `title`. */
  description: string;
  /** The title and description the listing has in its other languages, each under its tag. */
  translations: { language: string; title: string; description: string }[];
  /** Its bedrooms, beds and bathrooms, each `null` until its host counts it (and for every listing made before rooms). */
  rooms: { bedrooms: number | null; beds: number | null; bathrooms: number | null };
  /** Whether its host declared the house rules, the defaults kept included; `false` until then (a listing published before, `true`). */
  houseRulesDeclared: boolean;
  /** The currency every amount of the listing is in, ISO 4217; `EUR` until its host sets another (ADR 86). */
  currency: string;
  /**
   * Whether the listing is kept out of the search on its own: a unit of a room type is (ADR 109); `false` for every other listing, and
   * for every listing made before units.
   */
  unlisted: boolean;
  /**
   * Whether its host shows it in the search, `listed` or `unlisted`; `null` until its host chooses, when it is listed, and for every
   * listing made before the choice.
   */
  visibility: string | null;
  /**
   * The time zone its times are read in, as its host side set it or as found where the listing was placed; `null` until then, when its
   * country's main zone is read.
   */
  timeZone: string | null;
  /** Where the zone came from: its host side (`host`), whose word no placing overrides, or the place (`location`); `null` with no zone. */
  timeZoneBy: TimeZoneSource | null;
  /** What a traveller needs to get in, as its host side wrote it; `null` until then. Private (feature arrival-held-payout). */
  arrivalInstructions: string | null;
  /**
   * The host's local tips (restaurants, transport, what to see nearby), as its host side wrote them; `null` or left out until then.
   * Private, as the arrival instructions (feature local-tips).
   */
  localTips?: string | null;
  /** The longest stay of a free listing, in nights; `null` for a paid one, and for every listing made before free hosting. */
  freeMaxNights?: number | null;
  /** Whether the host of a free listing asks the traveller for a card verified at the provider, never charged; false otherwise. */
  freeCardRequired?: boolean;
  /**
   * What the listing is as an event venue (the event-venues storm): the people it receives, those it sleeps, the events it takes and the
   * deposit its host asks, in the listing's currency's minor unit; `null` or left out for a listing that is not one.
   */
  eventVenue?: { attendees: number; sleeps: number; eventTypes: string[]; deposit: number } | null;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  version: number;
}

/**
 * A listing: a place a host lets, and where it is in its life. The rules are the aggregate's: only its
 * host changes it, and its state moves only draft → published, published ⇄ suspended, and any state →
 * archived. A refused change is a failed Result; the description it holds was validated when it was made.
 */
/** How long an upload link is valid from when it is opened (ADR 130): thirty minutes. */
export const PHOTO_UPLOAD_LINK_MINUTES = 30;

/** An upload link's secret: a run of at least 32 letters and digits, drawn at random (ADR 130). */
export function isValidPhotoUploadSecret(secret: unknown): secret is string {
  return typeof secret === 'string' && /^[A-Za-z0-9]{32,}$/.test(secret);
}

/** A setting the host proposed, waiting for an administrator (ADR 124). */
export interface ProposedSetting {
  key: string;
  wording: string;
  family: SettingFamily;
  proposedAt: Date;
}

/** A listing has three proposed settings waiting at most (ADR 124). */
const MOST_PROPOSED_SETTINGS = 3;

export class Listing extends AggregateRoot {
  readonly #hostId: Id;
  #description: ListingDescription;
  #status: ListingStatus;
  #suspendedBy: SuspendedBy | null;
  #firstPublishedAt: Date | null;
  #stayLimits: StayLimits;
  #touristTax: TouristTax;
  #bookingMode: BookingMode;
  #amenities: Amenities;
  #settings: Settings;
  #houseRules: HouseRules;
  #location: Location | null;
  #bookingWindow: BookingWindow;
  #arrivalDays: ArrivalDays;
  #organisationId: Id | null;
  #verifiedAt: Date | null;
  #verificationDocuments: VerificationDocument[];
  #verificationRequestedAt: Date | null;
  #verificationRefusal: { reason: string; at: Date } | null;
  #photos: ListingPhoto[];
  #registrationNumber: RegistrationNumber | null;
  #country: Country;
  #defaultLanguage: Language;
  #text: string;
  #translations: ListingTranslation[];
  #currency: Currency;
  #rooms: Rooms;
  #houseRulesDeclared = false;
  #unlisted = false;
  #visibility: SearchVisibility | null = null;
  #timeZone: TimeZone | null = null;
  #timeZoneBy: TimeZoneSource | null = null;
  #arrivalInstructions: ArrivalInstructions | null = null;
  #localTips: LocalTips | null = null;
  #proposedSettings: ProposedSetting[] = [];
  #photoUploadLink: { secret: string; expiresAt: Date } | null = null;
  #freeHosting: FreeHosting | null = null;
  #eventVenue: EventVenue | null = null;
  /** Who is acting on the listing in the behaviour running now: set by the guard that let them, `null` for the platform (ADR 167). */
  #actor: string | null = null;
  /** The changes made since the listing was read or made, in the order they happened, for its history (ADR 167). */
  #changes: ListingChange[] = [];

  private constructor(
    id: Id,
    hostId: Id,
    description: ListingDescription,
    status: ListingStatus,
    suspendedBy: SuspendedBy | null,
    firstPublishedAt: Date | null,
    stayLimits: StayLimits,
    touristTax: TouristTax,
    bookingMode: BookingMode,
    amenities: Amenities,
    settings: Settings,
    houseRules: HouseRules,
    location: Location | null,
    bookingWindow: BookingWindow,
    arrivalDays: ArrivalDays,
    organisationId: Id | null,
    verifiedAt: Date | null,
    registrationNumber: RegistrationNumber | null,
    country: Country,
    defaultLanguage: Language,
    text: string,
    translations: ListingTranslation[],
    currency: Currency,
    verification: {
      documents: VerificationDocument[];
      requestedAt: Date | null;
      refusal: { reason: string; at: Date } | null;
    },
    photos: ListingPhoto[],
    rooms: Rooms,
    version: number,
  ) {
    super(id, version);
    this.#rooms = rooms;
    this.#photos = photos;
    this.#verificationDocuments = verification.documents;
    this.#verificationRequestedAt = verification.requestedAt;
    this.#verificationRefusal = verification.refusal;
    this.#currency = currency;
    this.#defaultLanguage = defaultLanguage;
    this.#text = text;
    this.#translations = translations;
    this.#country = country;
    this.#registrationNumber = registrationNumber;
    this.#verifiedAt = verifiedAt;
    this.#organisationId = organisationId;
    this.#bookingWindow = bookingWindow;
    this.#arrivalDays = arrivalDays;
    this.#hostId = hostId;
    this.#description = description;
    this.#status = status;
    this.#suspendedBy = suspendedBy;
    this.#firstPublishedAt = firstPublishedAt;
    this.#stayLimits = stayLimits;
    this.#touristTax = touristTax;
    this.#bookingMode = bookingMode;
    this.#amenities = amenities;
    this.#settings = settings;
    this.#houseRules = houseRules;
    this.#location = location;
  }

  /**
   * A new listing is a draft. It records that a host drafted it. Its id is born here, unless the listing is taken up from a thing another
   * context made and announced with its id — a unit of a room type (ADR 109): then it is built on that id, never on a new one
   * (DOMAIN-IDENTITY).
   */
  static create({
    id,
    hostId,
    description,
    country = Country.unset(),
    currency = Currency.default(),
    language = Language.default(),
    text = '',
    rooms = Rooms.unset(),
  }: {
    id?: Id;
    hostId: Id;
    description: ListingDescription;
    country?: Country;
    currency?: Currency;
    /** The language its title and description are written in; left out, the default language. */
    language?: Language;
    /** Its description, checked by `checkDescriptionText`; left out, none yet. */
    text?: string;
    /** Its bedrooms, beds and bathrooms; left out, none counted yet. */
    rooms?: Rooms;
  }): Listing {
    const listing = new Listing(
      id ?? Id.generate(),
      hostId,
      description,
      ListingStatus.DRAFT,
      null,
      null,
      StayLimits.unset(),
      TouristTax.unset(),
      BookingMode.unset(),
      Amenities.unset(),
      Settings.unset(),
      HouseRules.unset(),
      null,
      BookingWindow.unset(),
      ArrivalDays.unset(),
      null,
      null,
      null,
      country,
      language,
      text,
      [],
      currency,
      { documents: [], requestedAt: null, refusal: null },
      [],
      rooms,
      0,
    );
    listing.#actor = hostId.value;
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
    const suspendedBy =
      snapshot.suspendedBy === null
        ? null
        : (Object.values(SuspendedBy).find(each => each === snapshot.suspendedBy) ?? null);
    if (snapshot.suspendedBy !== null && suspendedBy === null) {
      throw new Error(`Listing ${snapshot.id} holds an unknown suspension`);
    }
    if ((status === ListingStatus.SUSPENDED) !== (suspendedBy !== null)) {
      throw new Error(`Listing ${snapshot.id} holds a suspension that does not match its status`);
    }

    const stayLimits = StayLimits.create({ minNights: snapshot.minNights, maxNights: snapshot.maxNights });
    if (stayLimits.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid stay limits`);

    const touristTax = TouristTax.create(snapshot.touristTax);
    if (touristTax.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid tourist tax`);

    const bookingMode = BookingMode.create(snapshot.bookingMode);
    if (bookingMode.isFailure()) throw new Error(`Listing ${snapshot.id} holds an unknown booking mode`);

    const amenities = Amenities.create(snapshot.amenities);
    if (amenities.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid amenities`);

    const settings = Settings.restore(snapshot.settings);
    if (settings.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid settings`);

    const houseRules = HouseRules.create(snapshot.houseRules);
    if (houseRules.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid house rules`);

    const location = snapshot.location ? Location.create(snapshot.location) : null;
    if (location && location.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid location`);

    const bookingWindow = BookingWindow.create(snapshot.bookingWindow);
    if (bookingWindow.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid booking window`);

    const arrivalDays = ArrivalDays.create(snapshot.arrivalDays);
    if (arrivalDays.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid arrival days`);

    const registrationNumber =
      snapshot.registrationNumber === null ? null : RegistrationNumber.create(snapshot.registrationNumber);
    if (registrationNumber?.isFailure()) {
      throw new Error(`Listing ${snapshot.id} holds an invalid registration number`);
    }

    const country = Country.create(snapshot.country);
    if (country.isFailure()) throw new Error(`Listing ${snapshot.id} holds an unknown country`);

    const defaultLanguage = Language.create(snapshot.defaultLanguage);
    if (defaultLanguage.isFailure()) throw new Error(`Listing ${snapshot.id} holds an unknown default language`);
    const text = checkDescriptionText(snapshot.description);
    if (text.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid description`);
    const translations = snapshot.translations.map(each => {
      const language = Language.create(each.language);
      const translation = language.isFailure()
        ? language
        : ListingTranslation.create({ language: language.data, title: each.title, description: each.description });
      if (translation.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid translation`);
      return translation.data;
    });

    const currency = Currency.create(snapshot.currency);
    if (currency.isFailure()) throw new Error(`Listing ${snapshot.id} holds an unknown currency`);

    const rooms = Rooms.create(snapshot.rooms);
    if (rooms.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid count of rooms`);

    const documents = snapshot.verificationDocuments.map(each => {
      if (!VerificationDocumentKind.isKind(each.kind) || !VerificationDocumentFile.isType(each.type)) {
        throw new Error(`Listing ${snapshot.id} holds an invalid verification document`);
      }
      if (Number.isNaN(new Date(each.sentAt).getTime())) {
        throw new Error(`Listing ${snapshot.id} holds a verification document sent at no time`);
      }
      const document: VerificationDocument = { ...each, kind: each.kind, type: each.type };
      return document;
    });
    if (
      snapshot.verificationRequestedAt !== null &&
      Number.isNaN(new Date(snapshot.verificationRequestedAt).getTime())
    ) {
      throw new Error(`Listing ${snapshot.id} holds a verification request made at no time`);
    }
    if (snapshot.verificationRefusal !== null && Number.isNaN(new Date(snapshot.verificationRefusal.at).getTime())) {
      throw new Error(`Listing ${snapshot.id} holds a verification refusal decided at no time`);
    }
    const photos = snapshot.photos.map(each => {
      if (!ListingPhotoFile.isType(each.type))
        throw new Error(`Listing ${snapshot.id} holds a photo of an unknown type`);
      if (Number.isNaN(new Date(each.addedAt).getTime())) {
        throw new Error(`Listing ${snapshot.id} holds a photo added at no time`);
      }
      const photo: ListingPhoto = { ...each, type: each.type };
      return photo;
    });
    if (new Set(photos.map(each => each.id)).size !== photos.length) {
      throw new Error(`Listing ${snapshot.id} holds a photo twice`);
    }

    const listing = new Listing(
      new Id(snapshot.id),
      new Id(snapshot.hostId),
      description.data,
      status,
      suspendedBy,
      snapshot.firstPublishedAt ? new Date(snapshot.firstPublishedAt) : null,
      stayLimits.data,
      touristTax.data,
      bookingMode.data,
      amenities.data,
      settings.data,
      houseRules.data,
      location ? location.data : null,
      bookingWindow.data,
      arrivalDays.data,
      snapshot.organisationId ? new Id(snapshot.organisationId) : null,
      snapshot.verifiedAt ? new Date(snapshot.verifiedAt) : null,
      registrationNumber?.data ?? null,
      country.data,
      defaultLanguage.data,
      text.data,
      translations,
      currency.data,
      {
        documents,
        requestedAt: snapshot.verificationRequestedAt ? new Date(snapshot.verificationRequestedAt) : null,
        refusal: snapshot.verificationRefusal
          ? { reason: snapshot.verificationRefusal.reason, at: new Date(snapshot.verificationRefusal.at) }
          : null,
      },
      photos,
      rooms.data,
      snapshot.version,
    );
    if (typeof snapshot.unlisted !== 'boolean') throw new Error(`Listing ${snapshot.id} holds an unknown search state`);
    if (typeof snapshot.houseRulesDeclared !== 'boolean')
      throw new Error(`Listing ${snapshot.id} holds no word on its house rules`);
    listing.#houseRulesDeclared = snapshot.houseRulesDeclared;
    if (snapshot.freeMaxNights !== undefined && snapshot.freeMaxNights !== null) {
      const freeHosting = FreeHosting.create(snapshot.freeMaxNights, snapshot.freeCardRequired === true);
      if (freeHosting.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid free stay length`);
      listing.#freeHosting = freeHosting.data;
    }
    if (snapshot.eventVenue !== undefined && snapshot.eventVenue !== null) {
      const venue = EventVenue.declare(snapshot.eventVenue, snapshot.currency);
      if (venue.isFailure()) throw new Error(`Listing ${snapshot.id} holds an invalid event venue`);
      listing.#eventVenue = venue.data;
    }
    listing.#proposedSettings = snapshot.proposedSettings.map(each => {
      const wording = SettingWording.from(each.wording);
      if (wording.isFailure() || wording.data.key !== each.key || !(each.family in SETTING_FAMILIES)) {
        throw new Error(`Listing ${snapshot.id} holds an invalid proposed setting`);
      }
      return {
        key: each.key,
        wording: each.wording,
        family: each.family as SettingFamily,
        proposedAt: new Date(each.proposedAt),
      };
    });
    listing.#unlisted = snapshot.unlisted;
    const link = snapshot.photoUploadLink ?? null;
    if (link !== null) {
      if (!isValidPhotoUploadSecret(link.secret) || Number.isNaN(Date.parse(link.expiresAt))) {
        throw new Error(`Listing ${snapshot.id} holds an invalid upload link`);
      }
      listing.#photoUploadLink = { secret: link.secret, expiresAt: new Date(link.expiresAt) };
    }
    if (snapshot.visibility !== null) {
      const visibility = SearchVisibility.create(snapshot.visibility);
      if (visibility.isFailure()) throw new Error(`Listing ${snapshot.id} holds an unknown visibility`);
      listing.#visibility = visibility.data;
    }
    if (snapshot.timeZone !== null) {
      const zone = TimeZone.create(snapshot.timeZone);
      if (zone.isFailure()) throw new Error(`Listing ${snapshot.id} holds an unknown time zone`);
      listing.#timeZone = zone.data;
      if (snapshot.timeZoneBy !== 'host' && snapshot.timeZoneBy !== 'location')
        throw new Error(`Listing ${snapshot.id} holds a time zone from nowhere`);
      listing.#timeZoneBy = snapshot.timeZoneBy;
    }
    if (snapshot.arrivalInstructions !== null) {
      const instructions = ArrivalInstructions.create(snapshot.arrivalInstructions);
      if (instructions.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid arrival instructions`);
      listing.#arrivalInstructions = instructions.data;
    }
    if (snapshot.localTips !== undefined && snapshot.localTips !== null) {
      const tips = LocalTips.create(snapshot.localTips);
      if (tips.isFailure()) throw new Error(`Listing ${snapshot.id} holds invalid local tips`);
      listing.#localTips = tips.data;
    }
    return listing;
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

  /** Who suspended the listing: its host, or moderation; `null` while it is not suspended. */
  get suspendedBy(): SuspendedBy | null {
    return this.#suspendedBy;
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

  get settings(): Settings {
    return this.#settings;
  }

  get houseRules(): HouseRules {
    return this.#houseRules;
  }

  get location(): Location | null {
    return this.#location;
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

  /** When an administrator verified the listing; `null` while it is not verified. */
  get verifiedAt(): Date | null {
    return this.#verifiedAt;
  }

  /** The documents sent for the listing's verification and not yet decided on, in the order sent (feature 106). */
  get verificationDocuments(): VerificationDocument[] {
    return this.#verificationDocuments.map(each => ({ ...each }));
  }

  /** When the host asked for the verification, while the request is pending; `null` otherwise. */
  get verificationRequestedAt(): Date | null {
    return this.#verificationRequestedAt;
  }

  /** The refusal of the last request, until a new request is made or the listing is verified; `null` otherwise. */
  get verificationRefusal(): { reason: string; at: Date } | null {
    return this.#verificationRefusal ? { ...this.#verificationRefusal } : null;
  }

  /** The registration number the host gave the listing; `null` until one is set. */
  /** The photos of the listing, in the host's order, the first the cover: copies, never the listing's own list. */
  get photos(): ListingPhoto[] {
    return this.#photos.map(each => ({ ...each }));
  }

  get registrationNumber(): RegistrationNumber | null {
    return this.#registrationNumber;
  }

  /** The country the listing is in: France until its host sets another. */
  get country(): Country {
    return this.#country;
  }

  /** The language the listing's own title and description are in: English until its host makes another the default. */
  get defaultLanguage(): Language {
    return this.#defaultLanguage;
  }

  /** The currency every amount of the listing is in: the euro until its host sets another (ADR 86). */
  get currency(): Currency {
    return this.#currency;
  }

  /**
   * The host, or a manager of its organisation, sets the currency the listing is priced in, until it is archived. Once the
   * listing has a booking, whatever its status, or a quote still valid, its amounts are promised in its currency: the change is
   * refused. The caller says whether it has, read when the command runs. The same currency changes nothing and records nothing.
   */
  setCurrency(by: ListingCaller, currency: Currency, committed: boolean): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (currency.equals(this.#currency)) return Result.ok();
    if (committed) return Result.fail(new ListingCurrencyIsCommitted());

    this.#currency = currency;
    this.record(ListingCurrencySetEvent.set({ listingId: this._id.value, currency: currency.code }));
    return Result.ok();
  }

  /** The bedrooms, beds and bathrooms of the place, each as counted by its host, or not said yet. */
  get rooms(): Rooms {
    return this.#rooms;
  }

  /** The description of the listing in its default language; its title is the description's, and `''` until written. */
  get descriptionText(): string {
    return this.#text;
  }

  /** The title and description the listing has in its languages other than the default, in the order they were written. */
  get translations(): ListingTranslation[] {
    return [...this.#translations];
  }

  /**
   * The host places the listing on the map, or moves it, at any time until the listing is archived. A place that is not the one
   * the listing had undoes its verification: an administrator verifies it again, and no entry is written for the loss.
   *
   * `zoneThere` is the time zone the place is in, as a locator found it (`null` when none did): the listing's times are read in it
   * from then on, unless its host side set a zone, whose word no placing overrides. A name that is not a zone is not taken: the listing
   * keeps the zone it had.
   */
  locate(by: ListingCaller, location: Location, zoneThere: string | null): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    if (!this.#location?.equals(location)) this.#verifiedAt = null;
    this.#location = location;
    const zone = zoneThere === null ? null : TimeZone.create(zoneThere);
    if (this.#timeZoneBy !== 'host' && zone?.isSuccess()) {
      this.#timeZone = zone.data;
      this.#timeZoneBy = 'location';
    }
    this.record(ListingLocatedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host sets the country the listing is in, at any time until the listing is archived. A different country undoes its
   * verification, as a changed city does: the place is no longer the one an administrator checked. The same country keeps it.
   */
  changeCountry(by: ListingCaller, country: Country): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    if (!this.#country.equals(country)) this.#verifiedAt = null;
    this.#country = country;
    this.record(ListingCountrySetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** The time zone the listing's times are read in: the one its host side set, else the one its place is in, else its country's. */
  get timeZone(): TimeZone {
    return this.#timeZone ?? TimeZone.ofCountry(this.#country.code);
  }

  /** Whether its host side set the time zone, rather than leaving the one its place or its country gives. */
  get timeZoneSet(): boolean {
    return this.#timeZoneBy === 'host';
  }

  /** Where the zone its times are read in comes from: its host side, its place, or its country's main zone. */
  get timeZoneFrom(): TimeZoneSource | 'country' {
    return this.#timeZoneBy ?? 'country';
  }

  /** What a traveller needs to get in; `null` until its host side writes it. */
  get arrivalInstructions(): ArrivalInstructions | null {
    return this.#arrivalInstructions;
  }

  /** The host's local tips; `null` until its host side writes them. */
  get localTips(): LocalTips | null {
    return this.#localTips;
  }

  /** The host side sets the time zone the listing's times are read in, at any time until the listing is archived. */
  setTimeZone(by: ListingCaller, raw: string): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    const timeZone = TimeZone.create(raw);
    if (timeZone.isFailure()) return Result.fail(timeZone.error);

    this.#timeZone = timeZone.data;
    this.#timeZoneBy = 'host';
    this.record(ListingTimeZoneSetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host side writes what a traveller needs to get in, at any time until the listing is archived. A stay already due its
   * instructions reads the ones written last.
   */
  setArrivalInstructions(by: ListingCaller, raw: string): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    const instructions = ArrivalInstructions.create(raw);
    if (instructions.isFailure()) return Result.fail(instructions.error);

    this.#arrivalInstructions = instructions.data;
    this.record(ArrivalInstructionsSetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host side writes its local tips (restaurants, transport, what to see nearby), at any time until the listing is archived.
   * Private, as the arrival instructions: the traveller of a paid booking reads them with those, from the day before the arrival.
   */
  setLocalTips(by: ListingCaller, raw: string): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    const tips = LocalTips.create(raw);
    if (tips.isFailure()) return Result.fail(tips.error);

    this.#localTips = tips.data;
    this.record(LocalTipsSetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host replaces the description, at any time until the listing is archived. A changed city undoes its verification: the
   * place is no longer the one an administrator checked. The same city, or any other change, keeps it. The text in the default
   * language is replaced when one is given, and kept otherwise; each count of rooms given replaces the one the listing had, and
   * one left out is kept.
   */
  describe(
    by: ListingCaller,
    description: ListingDescription,
    more: { text?: string; rooms?: Rooms } = {},
  ): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (more.text !== undefined) {
      const text = checkDescriptionText(more.text);
      if (text.isFailure()) return text;
      this.#text = text.data;
    }
    // A published listing let for a price keeps one: only a free listing, or a draft, has none (the free-hosting storm).
    if (
      description.value.nightlyPrice === null &&
      this.#freeHosting === null &&
      this.#status === ListingStatus.PUBLISHED
    )
      return Result.fail(new NightlyPriceMissing());
    if (more.rooms) this.#rooms = more.rooms.over(this.#rooms);

    if (description.value.city !== this.#description.value.city) this.#verifiedAt = null;
    this.#description = description;
    this.record(ListingDescribedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host writes the listing's title and description in a language, at any time until the listing is archived. In the default
   * language they are the listing's own; in another, that language's text is replaced, or written if it had none.
   */
  translate(by: ListingCaller, translation: ListingTranslation): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    if (translation.language.equals(this.#defaultLanguage)) {
      const description = this.#description.withTitle(translation.title);
      if (description.isFailure()) return description;
      this.#description = description.data;
      this.#text = translation.description;
    } else {
      this.#translations = [
        ...this.#translations.filter(each => !each.language.equals(translation.language)),
        translation,
      ];
    }
    this.record(ListingTranslatedEvent.set({ listingId: this._id.value, language: translation.language.tag }));
    return Result.ok();
  }

  /**
   * The host makes another language the listing's default, at any time until the listing is archived. The listing has to have
   * a text in it. The listing's own title and description become that language's, and the former default's text stays as a
   * translation in its language. The default already is the language asked for: nothing changes and nothing is recorded.
   */
  setDefaultLanguage(by: ListingCaller, language: Language): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (language.equals(this.#defaultLanguage)) return Result.ok();

    const next = this.#translations.find(each => each.language.equals(language));
    if (!next) return Result.fail(new NoTextInLanguage(language.tag));
    const former = ListingTranslation.create({
      language: this.#defaultLanguage,
      title: this.#description.value.title,
      description: this.#text,
    });
    if (former.isFailure()) return former;
    const description = this.#description.withTitle(next.title);
    if (description.isFailure()) return description;

    this.#description = description.data;
    this.#text = next.description;
    this.#defaultLanguage = language;
    this.#translations = [...this.#translations.filter(each => !each.language.equals(language)), former.data];
    this.record(ListingDefaultLanguageSetEvent.set({ listingId: this._id.value, language: language.tag }));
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
    if (this.#freeHosting && mode.name !== 'request') return Result.fail(new FreeListingIsOnRequest());
    if (this.#eventVenue && mode.name !== 'request') return Result.fail(new VenueIsOnRequest());

    this.#bookingMode = mode;
    this.record(BookingModeSetEvent.set({ listingId: this._id.value, mode: mode.name }));
    return Result.ok();
  }

  /**
   * The host side makes the listing free, with the longest stay it takes, or paid again (`null`), at any time until it is archived
   * (the free-hosting storm). A free listing is on request from then on. A listing is made paid only once it has a nightly price; it
   * stays on request until its host sets another mode. The stays already accepted keep what they were accepted under.
   */
  setFreeHosting(by: ListingCaller, freeHosting: FreeHosting | null): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (!freeHosting && this.#description.value.nightlyPrice === null) return Result.fail(new NightlyPriceMissing());
    if (freeHosting && this.#eventVenue) return Result.fail(new VenueIsNotFree());

    this.#freeHosting = freeHosting;
    if (freeHosting) {
      const request = BookingMode.create('request');
      if (request.isFailure()) return request;
      this.#bookingMode = request.data;
    }
    this.record(
      FreeHostingSetEvent.set({
        listingId: this._id.value,
        free: freeHosting !== null,
        maxNights: freeHosting?.maxNights ?? null,
        cardRequired: freeHosting?.cardRequired ?? false,
      }),
    );
    return Result.ok();
  }

  /**
   * The host side makes the listing an event venue, or a home again (`null`), at any time until it is archived (the event-venues
   * storm). A venue is never free, and is on request from then on; a listing made a home again stays on request until its host sets
   * another mode. The bookings already made keep what they were made under.
   */
  setEventVenue(by: ListingCaller, venue: EventVenue | null): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (venue && this.#freeHosting) return Result.fail(new VenueIsNotFree());

    this.#eventVenue = venue;
    if (venue) {
      const request = BookingMode.create('request');
      if (request.isFailure()) return request;
      this.#bookingMode = request.data;
    }
    this.record(
      EventVenueSetEvent.set({
        listingId: this._id.value,
        venue: venue !== null,
        attendees: venue?.attendees ?? null,
        sleeps: venue?.sleeps ?? null,
        eventTypes: venue?.eventTypes ?? [],
        deposit: venue?.deposit ?? null,
      }),
    );
    return Result.ok();
  }

  /** What the listing is as an event venue; `null` for a listing that is not one (the event-venues storm). */
  get eventVenue(): EventVenue | null {
    return this.#eventVenue;
  }

  /** Whether the listing is offered for nothing, and the longest stay it takes then; `null` for a paid listing. */
  get freeHosting(): FreeHosting | null {
    return this.#freeHosting;
  }

  /** Whether its host shows the listing in the search (the unlisted-listing storm). */
  get visibility(): SearchVisibility {
    return this.#visibility ?? SearchVisibility.listed();
  }

  /** Whether its host chose the visibility, rather than leaving the listed one every listing has. */
  get visibilityChosen(): boolean {
    return this.#visibility !== null;
  }

  /**
   * The host sets whether the listing shows in the search, in every state until it is archived; it changes the search only while the
   * listing is published, and nothing else of it: its state, its verification, its prices and its bookings stay as they are. The
   * visibility it already chose records nothing; choosing the listed one it had by default is a choice, recorded once.
   */
  setVisibility(by: ListingCaller, visibility: SearchVisibility): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (this.#visibility?.equals(visibility)) return Result.ok();

    this.#visibility = visibility;
    this.record(ListingVisibilitySetEvent.set({ listingId: this._id.value, visibility: visibility.name }));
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
   * The host declares the settings of the listing (where it is, what it looks onto, what is nearby, what kind of place it
   * is), replacing the set before, at any time until the listing is archived. None is needed to publish (ADR 122).
   */
  declareSettings(by: ListingCaller, settings: Settings): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#settings = settings;
    this.record(SettingsDeclaredEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /** The settings the host proposed that wait for an administrator (ADR 124), in the order proposed. */
  get proposedSettings(): ProposedSetting[] {
    return this.#proposedSettings.map(each => ({ ...each }));
  }

  /**
   * The host proposes a setting the list lacks, in their words and a family (ADR 124), at any time until the listing is archived. A
   * wording that reads as a setting of the list, or as one accepted or merged, is that setting, which the host declares; one that
   * reads as a refused proposal is refused again; the listing proposes the same words once, and three at most wait.
   */
  proposeSetting(
    by: ListingCaller,
    wording: SettingWording,
    family: SettingFamily,
    catalogue: SettingCatalogue,
    at: Date,
  ): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    const verdict = catalogue.verdictOf(wording.key);
    if (verdict && 'listed' in verdict) return Result.fail(new SettingAlreadyListed(verdict.listed));
    if (verdict && 'refused' in verdict) return Result.fail(new SettingRefused(wording.text));
    if (this.#proposedSettings.some(each => each.key === wording.key)) {
      return Result.fail(new SettingAlreadyProposed(wording.text));
    }
    if (this.#proposedSettings.length >= MOST_PROPOSED_SETTINGS) {
      return Result.fail(new TooManySettingProposals(this.#proposedSettings.length));
    }

    this.#proposedSettings = [
      ...this.#proposedSettings,
      { key: wording.key, wording: wording.text, family, proposedAt: at },
    ];
    this.record(
      SettingProposedEvent.set({
        listingId: this._id.value,
        key: wording.key,
        wording: wording.text,
        family,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * An administrator's decision on the words `key` reaches the listing (ADR 124): the proposal leaves it and, accepted or merged,
   * `setting` joins its settings. A listing that does not propose those words is not changed: answers whether it was.
   */
  settleProposedSetting(
    key: string,
    decision: {
      proposalId: string;
      outcome: 'accepted' | 'merged' | 'refused';
      setting: string | null;
      labels: { fr: string; en: string } | null;
      reason: string | null;
    },
  ): boolean {
    this.#actor = null;
    const proposed = this.#proposedSettings.find(each => each.key === key);
    if (!proposed) return false;

    this.#proposedSettings = this.#proposedSettings.filter(each => each.key !== key);
    if (decision.setting !== null) this.#settings = this.#settings.with(decision.setting);
    this.record(
      ProposedSettingSettledEvent.set({
        listingId: this._id.value,
        hostId: this.#hostId.value,
        title: this.#description.value.title,
        proposalId: decision.proposalId,
        wording: proposed.wording,
        outcome: decision.outcome,
        setting: decision.setting,
        labels: decision.labels,
        reason: decision.reason,
      }),
    );
    return true;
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
    this.#houseRulesDeclared = true;
    this.record(HouseRulesDeclaredEvent.set({ listingId: this._id.value }));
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

  /**
   * The host, or a manager of its organisation, sets the registration number of the listing, at any time until the listing is archived.
   * The number is checked against the city's format when the listing is published, not here: a listing published before a change stays published.
   */
  setRegistrationNumber(by: ListingCaller, number: RegistrationNumber): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());

    this.#registrationNumber = number;
    this.record(RegistrationNumberSetEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * A draft or a host-suspended listing becomes bookable. Publishing again keeps the first moment it was published. A listing
   * moderation suspended is not published again by its host or a manager: only an administrator reinstates it. Its city's rule is
   * checked here and only here: a listing whose city requires a number is published with one that matches the city's format.
   */
  publish(by: ListingCaller, cityRule: CityRegistrationRule, at: Date): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#suspendedBy === SuspendedBy.MODERATION) return Result.fail(new ListingIsSuspendedByModeration());
    if (this.#status !== ListingStatus.DRAFT && this.#status !== ListingStatus.SUSPENDED) {
      return Result.fail(new ListingCannotBePublished(this.#status));
    }
    if (!this.#freeHosting && this.#description.value.nightlyPrice === null) {
      return Result.fail(new NightlyPriceMissing());
    }
    // Free hosting is not a let: a city's registration number is asked of a let only (the free-hosting storm). A venue that sleeps
    // nobody lets no bed either (the event-venues storm).
    const lets = !this.#freeHosting && (this.#eventVenue === null || this.#eventVenue.sleeps > 0);
    if (lets && !cityRule.accepts(this.#registrationNumber?.value.number ?? null)) {
      return Result.fail(
        this.#registrationNumber ? new RegistrationNumberDoesNotMatch() : new RegistrationNumberRequired(),
      );
    }

    this.#status = ListingStatus.PUBLISHED;
    this.#suspendedBy = null;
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
    this.#suspendedBy = SuspendedBy.HOST;
    this.record(ListingSuspendedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * An upheld report suspends the listing by moderation, whatever its state but archived: a listing the host suspended is
   * suspended by moderation from then on, and one already suspended by moderation is left as it is. An archived listing stays archived.
   * Says whether the listing changed, so that a reaction saves only what it changed.
   */
  suspendByModeration(): boolean {
    this.#actor = null;
    if (this.#status === ListingStatus.ARCHIVED) return false;
    if (this.#suspendedBy === SuspendedBy.MODERATION) return false;

    this.#status = ListingStatus.SUSPENDED;
    this.#suspendedBy = SuspendedBy.MODERATION;
    this.record(ListingSuspendedByModerationEvent.set({ listingId: this._id.value }));
    return true;
  }

  /**
   * An administrator reinstates a listing moderation suspended: it is published again, found and booked as before. The note, the
   * administrator and the time of the decision are recorded with the fact, for the audit log (feature 67).
   */
  reinstate(note: ReinstatementNote, by: Id, at: Date): IResult<undefined> {
    this.#actor = by.value;
    if (this.#status !== ListingStatus.SUSPENDED || this.#suspendedBy !== SuspendedBy.MODERATION) {
      return Result.fail(new ListingNotSuspendedByModeration());
    }

    this.#status = ListingStatus.PUBLISHED;
    this.#suspendedBy = null;
    this.record(
      ListingReinstatedEvent.set({
        listingId: this._id.value,
        note: note.value,
        adminId: by.value,
        at: at.toISOString(),
        hostId: this.#hostId.value,
        title: this.#description.value.title,
      }),
    );
    return Result.ok();
  }

  /**
   * The upheld decision that suspended the listing by moderation was reversed on appeal (ADR 154): it is published again, as a
   * reinstatement makes it, with no administrator's note of its own. A listing not suspended by moderation (reinstated already, or
   * archived since) is left as it is; says whether it changed, so that a reaction saves only what it changed.
   */
  liftModerationSuspension(): boolean {
    this.#actor = null;
    if (this.#status !== ListingStatus.SUSPENDED || this.#suspendedBy !== SuspendedBy.MODERATION) return false;

    this.#status = ListingStatus.PUBLISHED;
    this.#suspendedBy = null;
    this.record(ListingModerationSuspensionLiftedEvent.set({ listingId: this._id.value }));
    return true;
  }

  /**
   * An administrator verifies a listing that is not archived, with the note of what was checked. A listing already verified is
   * not verified again. The administrator, the note and the time of the decision are recorded with the fact, for the audit log (feature 67).
   * A verification request pending on the listing is closed by it: its documents are discarded with the decision, and
   * `VerificationDocumentsDiscarded` is recorded beside `ListingVerified` (feature 106); a listing with no request is verified as before.
   * Answers the ids of the documents discarded, whose bytes the caller deletes in the same transaction.
   */
  verify(note: VerificationNote, by: Id, at: Date): IResult<{ discardedDocumentIds: string[] }> {
    this.#actor = by.value;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (this.#verifiedAt) return Result.fail(new ListingAlreadyVerified());

    this.#verifiedAt = at;
    this.#verificationRefusal = null;
    this.record(
      ListingVerifiedEvent.set({
        listingId: this._id.value,
        note: note.value,
        adminId: by.value,
        at: at.toISOString(),
      }),
    );
    if (this.#verificationRequestedAt === null) return Result.ok({ discardedDocumentIds: [] });
    this.#verificationRequestedAt = null;
    const discardedDocumentIds = this.takeVerificationDocuments();
    this.record(
      VerificationDocumentsDiscardedEvent.set({ listingId: this._id.value, documentIds: discardedDocumentIds }),
    );
    return Result.ok({ discardedDocumentIds });
  }

  /**
   * The host, or a manager of its organisation, sends a document for the listing's verification: its identity or a proof of the home
   * (feature 106). A document of a kind already sent replaces it, while no request is pending: once the host asked, the documents are
   * the request's until an administrator decides. A listing verified, or archived, takes none. The file is a PDF, a JPEG or a PNG of
   * 1 byte to 5 MB, read from its bytes. Records `VerificationDocumentSent`, and answers the document as it is kept, with the id of
   * the one it replaced, whose bytes the caller deletes.
   */
  sendVerificationDocument(
    by: ListingCaller,
    kind: VerificationDocumentKind,
    file: { name: unknown; bytes: Uint8Array },
    at: Date,
  ): IResult<{ document: VerificationDocument; replacedDocumentId: string | null }> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (this.#verifiedAt) return Result.fail(new ListingAlreadyVerified());
    if (this.#verificationRequestedAt) return Result.fail(new VerificationRequestPending());
    const checked = VerificationDocumentFile.create(file.name, file.bytes);
    if (checked.isFailure()) return checked;

    const replaced = this.#verificationDocuments.find(each => each.kind === kind.name) ?? null;
    const document: VerificationDocument = {
      id: Id.generate().value,
      kind: kind.name,
      name: checked.data.name,
      type: checked.data.type,
      size: checked.data.size,
      sentAt: at.toISOString(),
    };
    this.#verificationDocuments = [...this.#verificationDocuments.filter(each => each !== replaced), document];
    this.record(
      VerificationDocumentSentEvent.set({
        listingId: this._id.value,
        documentId: document.id,
        kind: document.kind,
        replacedDocumentId: replaced?.id ?? null,
      }),
    );
    return Result.ok({ document: { ...document }, replacedDocumentId: replaced?.id ?? null });
  }

  /**
   * The host, or a manager of its organisation, asks for the verification of the listing, once a document of each kind is sent
   * (feature 106). One request is pending at a time; a listing verified, or archived, takes none. The refusal of an earlier
   * request is left behind: the new request is read as pending. Records `ListingVerificationRequested`.
   */
  requestVerification(by: ListingCaller, at: Date): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (this.#verifiedAt) return Result.fail(new ListingAlreadyVerified());
    if (this.#verificationRequestedAt) return Result.fail(new VerificationRequestPending());
    const missing = VERIFICATION_DOCUMENT_KINDS.find(
      kind => !this.#verificationDocuments.some(each => each.kind === kind),
    );
    if (missing) return Result.fail(new VerificationDocumentMissing(missing));

    this.#verificationRequestedAt = at;
    this.#verificationRefusal = null;
    this.record(ListingVerificationRequestedEvent.set({ listingId: this._id.value, at: at.toISOString() }));
    return Result.ok();
  }

  /**
   * An administrator refuses the verification request pending on the listing, with the reason the host reads (feature 106): the
   * request is closed, its documents are discarded with the decision, and the host may ask again with other documents. The
   * administrator, the reason and the time are recorded with the fact, for the audit log (feature 67). Records
   * `ListingVerificationRefused` and `VerificationDocumentsDiscarded`; answers the ids of the documents discarded, whose bytes the
   * caller deletes in the same transaction.
   */
  refuseVerification(reason: VerificationRefusalReason, by: Id, at: Date): IResult<{ discardedDocumentIds: string[] }> {
    this.#actor = by.value;
    if (this.#verificationRequestedAt === null) return Result.fail(new VerificationRequestNotPending());

    this.#verificationRequestedAt = null;
    this.#verificationRefusal = { reason: reason.value, at };
    this.record(
      ListingVerificationRefusedEvent.set({
        listingId: this._id.value,
        reason: reason.value,
        adminId: by.value,
        at: at.toISOString(),
      }),
    );
    const discardedDocumentIds = this.takeVerificationDocuments();
    this.record(
      VerificationDocumentsDiscardedEvent.set({ listingId: this._id.value, documentIds: discardedDocumentIds }),
    );
    return Result.ok({ discardedDocumentIds });
  }

  /** Drops every document of the request and answers their ids: the decision records that they were discarded, and the caller deletes the bytes. */
  private takeVerificationDocuments(): string[] {
    const documentIds = this.#verificationDocuments.map(each => each.id);
    this.#verificationDocuments = [];
    return documentIds;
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
    this.#suspendedBy = null;
    this.record(ListingArchivedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host, or a manager of its organisation, adds a photo to the listing, at any time until the listing is archived (feature
   * listing-photos): the file was checked (a JPEG, a PNG or a WebP read from its bytes, 1 byte to 10 MB, a name of 1 to 200
   * characters) and its bytes are in the object store under `object.key`, served at `object.url`, which the listing keeps. Twenty
   * photos at most (`TooManyPhotos`); the new one is the last. Records `ListingPhotoAdded`, and answers the photo as it is kept. An
   * import gives the photo's origin (feature import-listing-photos), which the listing keeps with it.
   */
  addPhoto(
    by: ListingCaller,
    file: ListingPhotoFile,
    object: { key: string; url: string },
    at: Date,
    origin?: ListingPhotoOrigin,
  ): IResult<ListingPhoto> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    const taken = this.takePhoto(file, object, at, origin);
    if (taken.isFailure()) return taken;
    this.record(ListingPhotoAddedEvent.set({ listingId: this._id.value, photoId: taken.data.id, key: taken.data.key }));
    return taken;
  }

  /**
   * Whoever holds the listing's upload link adds a photo, without signing in (ADR 130): the link carries the proof, and the photo
   * is taken as the host's would be. A link that is no longer the listing's (closed, or replaced by a newer one) is
   * `PhotoUploadLinkClosed`; one past its thirty minutes, `PhotoUploadLinkExpired`.
   */
  addPhotoByLink(
    secret: string,
    file: ListingPhotoFile,
    object: { key: string; url: string },
    at: Date,
  ): IResult<ListingPhoto> {
    this.#actor = null;
    const open = this.photoUploadLinkOpen(secret, at);
    if (open.isFailure()) return open;
    const taken = this.takePhoto(file, object, at);
    if (taken.isFailure()) return taken;
    this.record(ListingPhotoAddedEvent.set({ listingId: this._id.value, photoId: taken.data.id, key: taken.data.key }));
    return taken;
  }

  /** Whether `secret` is the listing's upload link and still open at `at`: refused by name otherwise (ADR 130). */
  photoUploadLinkOpen(secret: string, at: Date): IResult<{ expiresAt: Date }> {
    const link = this.#photoUploadLink;
    if (!link || link.secret !== secret) return Result.fail(new PhotoUploadLinkClosed());
    if (at.getTime() >= link.expiresAt.getTime())
      return Result.fail(new PhotoUploadLinkExpired(link.expiresAt.toISOString()));
    return Result.ok({ expiresAt: link.expiresAt });
  }

  /**
   * The host, or a manager of its organisation, opens an upload link for the listing (ADR 130): `secret`, drawn at random, valid
   * thirty minutes from `at`, to add photos without signing in. A link already open is closed by it. Refused on an archived
   * listing. Records `PhotoUploadLinkOpened`, never the secret.
   */
  openPhotoUploadLink(by: ListingCaller, secret: string, at: Date): IResult<{ secret: string; expiresAt: Date }> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (!isValidPhotoUploadSecret(secret) || secret.includes(this._id.value)) {
      return Result.fail(new InvalidPhotoUploadLink());
    }

    if (this.#photoUploadLink) this.record(PhotoUploadLinkClosedEvent.set({ listingId: this._id.value }));
    const expiresAt = new Date(at.getTime() + PHOTO_UPLOAD_LINK_MINUTES * 60_000);
    this.#photoUploadLink = { secret, expiresAt };
    this.record(PhotoUploadLinkOpenedEvent.set({ listingId: this._id.value, expiresAt: expiresAt.toISOString() }));
    return Result.ok({ secret, expiresAt });
  }

  /** The host, or a manager of its organisation, closes the listing's upload link (ADR 130); with none open, nothing changes. */
  closePhotoUploadLink(by: ListingCaller): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (!this.#photoUploadLink) return Result.ok();

    this.#photoUploadLink = null;
    this.record(PhotoUploadLinkClosedEvent.set({ listingId: this._id.value }));
    return Result.ok();
  }

  /**
   * Whether `by` may add photos to the listing now, and how many more it takes (feature import-listing-photos): the listing's side
   * only (`NotYourListing`), never once archived (`ListingIsArchived`). An import asks before it reads a single file, so that a
   * caller the listing refuses has nothing fetched or kept; the listing decides again on each photo it is given.
   */
  photoRoomFor(by: ListingCaller): IResult<number> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    return Result.ok(Math.max(0, MAX_LISTING_PHOTOS - this.#photos.length));
  }

  /**
   * The listing's photo that a file already is (feature import-listing-photos): the one added from the same source, or the one
   * whose bytes have the same hash; `null` when there is none. A photo removed is no longer one, so the file may come again.
   */
  photoAlreadyImported(match: { source?: string; sha256?: string }): ListingPhoto | null {
    const found = this.#photos.find(
      each =>
        (match.source !== undefined && each.source === match.source) ||
        (match.sha256 !== undefined && each.sha256 === match.sha256),
    );
    return found ? { ...found } : null;
  }

  /** The photo taken, whoever adds it: refused on an archived listing and past twenty photos; the caller records the fact. */
  private takePhoto(
    file: ListingPhotoFile,
    object: { key: string; url: string },
    at: Date,
    origin?: ListingPhotoOrigin,
  ): IResult<ListingPhoto> {
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (this.#photos.length >= MAX_LISTING_PHOTOS) return Result.fail(new TooManyPhotos(MAX_LISTING_PHOTOS));

    const photo: ListingPhoto = {
      id: Id.generate().value,
      key: object.key,
      url: object.url,
      type: file.type,
      size: file.size,
      addedAt: at.toISOString(),
      ...(origin && { source: origin.source, sha256: origin.sha256 }),
    };
    this.#photos = [...this.#photos, photo];
    return Result.ok({ ...photo });
  }

  /**
   * The host, or a manager of its organisation, puts the photos in a new order, the first the cover, at any time until the listing is
   * archived (feature listing-photos). The order names each photo of the listing once and no other (`InvalidPhotoOrder`). Records
   * `ListingPhotosReordered`.
   */
  reorderPhotos(by: ListingCaller, photoIds: unknown): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    if (!Array.isArray(photoIds) || photoIds.some(each => typeof each !== 'string')) {
      return Result.fail(new InvalidPhotoOrder(photoIds));
    }
    const ids = photoIds as string[];
    const sameSet =
      ids.length === this.#photos.length &&
      new Set(ids).size === ids.length &&
      ids.every(id => this.#photos.some(each => each.id === id));
    if (!sameSet) return Result.fail(new InvalidPhotoOrder(photoIds));

    this.#photos = ids.map(id => this.#photos.find(each => each.id === id)!);
    this.record(ListingPhotosReorderedEvent.set({ listingId: this._id.value, photoIds: [...ids] }));
    return Result.ok();
  }

  /**
   * The host, or a manager of its organisation, removes a photo from the listing, at any time until the listing is archived (feature
   * listing-photos). A photo the listing does not have is `PhotoNotFound`. Records `ListingPhotoRemoved` with the object's key, so that
   * the reaction removes the object once the fact is durable.
   */
  removePhoto(by: ListingCaller, photoId: string): IResult<undefined> {
    const owned = this.ownedBy(by);
    if (owned.isFailure()) return owned;
    if (this.#status === ListingStatus.ARCHIVED) return Result.fail(new ListingIsArchived());
    const photo = this.#photos.find(each => each.id === photoId);
    if (!photo) return Result.fail(new PhotoNotFound(photoId));

    this.#photos = this.#photos.filter(each => each !== photo);
    this.record(ListingPhotoRemovedEvent.set({ listingId: this._id.value, photoId: photo.id, key: photo.key }));
    return Result.ok();
  }

  /** Whether the listing is kept out of the search on its own, as a unit of a room type is (ADR 109). */
  get unlisted(): boolean {
    return this.#unlisted;
  }

  /**
   * The listing is kept out of the search on its own: it became a unit of a room type, which is searched in its place (ADR 109). Nothing
   * else of it changes — its state, its calendar, its price and its booking stay a listing's. A listing already out of the search
   * changes nothing and records nothing.
   */
  unlist(): boolean {
    this.#actor = null;
    if (this.#unlisted) return false;
    this.#unlisted = true;
    this.record(ListingUnlistedEvent.set({ listingId: this._id.value }));
    return true;
  }

  /** The listing is searched on its own again: it is a unit of no room type any more. One searched already records nothing. */
  relist(): boolean {
    this.#actor = null;
    if (!this.#unlisted) return false;
    this.#unlisted = false;
    this.record(ListingRelistedEvent.set({ listingId: this._id.value }));
    return true;
  }

  /** The changes made since the listing was read or made, oldest first, for the repository to store in its history (ADR 167). */
  changes(): ListingChange[] {
    return this.#changes.map(change => ({ ...change, details: { ...change.details } }));
  }

  toSnapshot(): ListingSnapshot {
    const { title, city, capacity, nightlyPrice, cleaningFee, cancellationPolicy } = this.#description.value;
    return {
      id: this._id.value,
      hostId: this.#hostId.value,
      title,
      city,
      country: this.#country.code,
      capacity,
      nightlyPrice,
      cleaningFee,
      cancellationPolicy,
      status: this.#status,
      suspendedBy: this.#suspendedBy,
      firstPublishedAt: this.#firstPublishedAt?.toISOString() ?? null,
      minNights: this.#stayLimits.value.minNights,
      maxNights: this.#stayLimits.value.maxNights,
      touristTax: this.#touristTax.value.perGuestPerNight,
      bookingMode: this.#bookingMode.name,
      amenities: this.#amenities.names,
      settings: this.#settings.names,
      proposedSettings: this.#proposedSettings.map(each => ({ ...each, proposedAt: each.proposedAt.toISOString() })),
      photoUploadLink: this.#photoUploadLink
        ? { secret: this.#photoUploadLink.secret, expiresAt: this.#photoUploadLink.expiresAt.toISOString() }
        : null,
      houseRules: { ...this.#houseRules.value },
      location: this.#location ? { ...this.#location.value } : null,
      bookingWindow: {
        minNoticeDays: this.#bookingWindow.value.minNoticeDays,
        maxAdvanceDays: this.#bookingWindow.value.maxAdvanceDays,
      },
      arrivalDays: {
        checkInDays: this.#arrivalDays.checkInDays,
        checkOutDays: this.#arrivalDays.checkOutDays,
      },
      organisationId: this.#organisationId?.value ?? null,
      verifiedAt: this.#verifiedAt?.toISOString() ?? null,
      verificationDocuments: this.#verificationDocuments.map(each => ({ ...each })),
      verificationRequestedAt: this.#verificationRequestedAt?.toISOString() ?? null,
      verificationRefusal: this.#verificationRefusal
        ? { reason: this.#verificationRefusal.reason, at: this.#verificationRefusal.at.toISOString() }
        : null,
      registrationNumber: this.#registrationNumber?.value.number ?? null,
      photos: this.#photos.map(each => ({ ...each })),
      defaultLanguage: this.#defaultLanguage.tag,
      description: this.#text,
      translations: this.#translations.map(each => ({
        language: each.language.tag,
        title: each.title,
        description: each.description,
      })),
      currency: this.#currency.code,
      rooms: { ...this.#rooms.value },
      houseRulesDeclared: this.#houseRulesDeclared,
      unlisted: this.#unlisted,
      visibility: this.#visibility?.name ?? null,
      timeZone: this.#timeZone?.name ?? null,
      timeZoneBy: this.#timeZoneBy,
      arrivalInstructions: this.#arrivalInstructions?.text ?? null,
      localTips: this.#localTips?.text ?? null,
      freeMaxNights: this.#freeHosting?.maxNights ?? null,
      freeCardRequired: this.#freeHosting?.cardRequired ?? false,
      eventVenue: this.#eventVenue
        ? {
            attendees: this.#eventVenue.attendees,
            sleeps: this.#eventVenue.sleeps,
            eventTypes: this.#eventVenue.eventTypes,
            deposit: this.#eventVenue.deposit,
          }
        : null,
      version: this.version,
    };
  }

  /**
   * The host of the listing changes it, and so does a manager of the organisation it is in: the caller says whether it
   * manages that organisation, read when the command runs. A viewer, and anyone else, changes nothing.
   */
  private ownedBy(by: ListingCaller): IResult<undefined> {
    const actsForHost = this.#hostId.equals(by.id) || (by.managesOrganisation && this.#organisationId !== null);
    if (!actsForHost) return Result.fail(new NotYourListing());
    this.#actor = by.id.value;
    return Result.ok();
  }

  /** Only the host of the listing moves it into an organisation: a manager of another organisation may not. */
  private hostOnly(by: Id): IResult<undefined> {
    if (!this.#hostId.equals(by)) return Result.fail(new NotYourListing());
    this.#actor = by.value;
    return Result.ok();
  }

  /** Every fact the listing records is also a change of its history, made by whoever the guard let act (ADR 167). */
  protected override record(event: Event<unknown>): void {
    super.record(event);
    const change = listingChangeOf(event, this.#actor);
    if (change) this.#changes.push(change);
  }
}
