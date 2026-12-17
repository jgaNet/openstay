import { CountryCode } from '@Contexts/Listings/Domain/Listing/Country';
import { LocationView } from '@Contexts/Listings/Domain/Listing/LocationAsRead';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { SuspendedBy } from '@Contexts/Listings/Domain/Listing/SuspendedBy';

/** A listing as a screen reads it: what the host said about it, and where it is in its life. */
export interface ListingView {
  id: string;
  hostId: string;
  /** The title in `language`: the listing's own when `language` is its default, the translation's otherwise. */
  title: string;
  /** The description in `language`; `''` until one was written. */
  description: string;
  /** The language the title and the description are in: the best match for the reader's `Accept-Language`, else the default. */
  language: string;
  /** The language the listing's own title and description are in: `en` until its host makes another the default. */
  defaultLanguage: string;
  city: string;
  /** The country the listing is in, as its ISO 3166-1 alpha-2 code: `FR` until its host sets another. */
  country: CountryCode;
  capacity: number;
  /** The bedrooms, beds and bathrooms of the place, each as its host counted it; `null` until counted. */
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  /** The price of a night in cents; `null` while it has none, as a free listing has none (the free-hosting storm). */
  nightlyPrice: number | null;
  /** Whether its host offers it for nothing (couch surfing): always on request, no price, no tourist tax. */
  free: boolean;
  /** The longest stay a free listing takes, in nights; `null` for a paid one. */
  freeMaxNights: number | null;
  /** Whether the host of a free listing asks the traveller for a card verified at the provider, never charged; false for a paid one. */
  freeCardRequired: boolean;
  /**
   * What the listing is as an event venue (the event-venues storm): the people it receives, those it sleeps, the events it takes and the
   * deposit asked, in the listing's currency's minor unit; `null` for a listing that is not one.
   */
  eventVenue: EventVenueView | null;
  cleaningFee: number;
  /** The currency every amount of the listing is in, ISO 4217: `EUR` until its host sets another (ADR 86). */
  currency: string;
  cancellationPolicy: CancellationPolicy;
  status: ListingStatus;
  /** Who suspended the listing: its host or moderation; `null` while it is not suspended. */
  suspendedBy: SuspendedBy | null;
  /** The shortest and the longest stay the listing takes, in nights. */
  minNights: number;
  maxNights: number;
  /** The city's tourist tax per guest and per night, in cents; 0 until the host declares it. */
  touristTax: number;
  /** How the listing is booked: `instant` until its host sets `request`. */
  bookingMode: string;
  /** The amenities the listing offers, in the order of the fixed list of amenities; none until declared. */
  amenities: string[];
  /** Where the listing is and what kind of place it is, in the order of the closed list of settings (ADR 122); none until declared. */
  settings: string[];
  /** The settings its host proposed that wait for an administrator (ADR 124): shown, searched by no one; in the order proposed. */
  proposedSettings: { wording: string; family: string }[];
  houseRules: HouseRulesView;
  /** Whether the host declared the house rules, the defaults kept included; `false` while they are the defaults no one confirmed. */
  houseRulesDeclared: boolean;
  /**
   * The time zone its times are read in (the arrival hour): the one its host side set, else the one found where it was placed, else its
   * country's main zone.
   */
  timeZone: string;
  /** Whether its host side set the time zone, rather than leaving the one its place or its country gives. */
  timeZoneSet: boolean;
  /** Where its time zone comes from: its host side, the place it was put at, or its country. */
  timeZoneFrom: 'host' | 'location' | 'country';
  /**
   * What a traveller needs to get in, to its host side's own reads only; `null` to anyone else, and until written. A traveller reads
   * them through the booking, from the day before the arrival (feature arrival-held-payout).
   */
  arrivalInstructions: string | null;
  /**
   * The host's local tips, to its host side's own reads only; `null` to anyone else, and until written. A traveller reads them with the
   * arrival instructions, through the booking (feature local-tips).
   */
  localTips: string | null;
  /**
   * Whether its host shows it in the search, `listed` or `unlisted` (the unlisted-listing storm), to its host side's own reads only;
   * `null` to anyone else, who reads the listing the same either way.
   */
  visibility: string | null;
  /** Whether its host chose the visibility, to its host side's own reads; `false` to anyone else. */
  visibilitySet: boolean;
  /**
   * Where the listing is on the map, in degrees, as its reader is answered it (ADR 115): a home moved from the point its host set by
   * at most `withinMetres` (100), a unit of a room type exactly (`withinMetres` 0); exactly to its host's own reads. `null` until its
   * host places it.
   */
  location: LocationView | null;
  /** The fewest days of notice a stay needs and how many days ahead it may start; 0 and 365 until its host sets them. */
  bookingWindow: { minNoticeDays: number; maxAdvanceDays: number };
  /** The weekdays a stay may start on and may end on, each in the order of the week; every day until its host sets them. */
  arrivalDays: { checkInDays: string[]; checkOutDays: string[] };
  /** The organisation the listing belongs to, or `null` while it belongs to none. */
  organisationId: string | null;
  /** Whether an administrator verified the listing, and it has not changed its address since; `false` until one does. */
  verified: boolean;
  /** When the listing was verified, ISO 8601; `null` while it is not verified. */
  verifiedAt: string | null;
  /** The registration number the host gave the listing, as given; `null` until one is set. */
  registrationNumber: string | null;
  /** The photos of the listing, in the host's order, the first the cover; none until the host adds one (feature listing-photos). */
  photos: ListingPhotoView[];
}

/**
 * A photo of a listing as a screen reads it (feature listing-photos): its id, the stable public address its bytes are served at, its
 * type and size, and when it was added, ISO 8601. The bytes are never in a read model: the address serves them.
 */
export interface ListingPhotoView {
  id: string;
  url: string;
  type: string;
  size: number;
  addedAt: string;
}

/** The title and the description a listing has in one language, as a screen reads them in that language. */
export interface ListingTranslationView {
  language: string;
  title: string;
  description: string;
}

/** The house rules as a screen reads them: what is allowed, and the times of arrival and departure, as HH:MM. */
export interface HouseRulesView {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

/** The pricing terms of a listing, as Pricing keeps them: the discounts, the extra guest fee and the last-minute discount, as a screen reads them. */
export interface ListingPricingView {
  /** The weekly and the monthly discounts, each a whole percentage; 0 and 0 until its host sets them. */
  discounts: { weeklyPercent: number; monthlyPercent: number };
  /** The guests the price includes and the fee for each guest above them, or `null` until its host sets one. */
  extraGuests: { fromGuests: number; perGuestPerNight: number } | null;
  /** The discount of the stays that start within `withinDays` days from today, or `null` until its host sets one. */
  lastMinute: { withinDays: number; percent: number } | null;
}

/** A listing as a screen reads it: what the host said about it, its pricing terms, and where it is in its life. */
export type ListingDetailView = ListingView & ListingPricingView;

/** A document sent for a listing's verification, as its host side reads it: what it is, never its bytes (feature 106). */
export interface VerificationDocumentView {
  id: string;
  kind: string;
  name: string;
  type: string;
  size: number;
  /** When it was sent, ISO 8601. */
  sentAt: string;
}

/**
 * Where a listing's verification stands, as its host side reads it (feature 106): `none` until a request is made, `pending` from the
 * request to the decision, `refused` after a refusal until a new request, `verified` once an administrator verified it. `documents` are
 * the ones the listing holds now: those sent before the request, those of the pending request, none after a decision. The reason and
 * the time of a refusal, and the time of the verification, are given where the state is theirs and `null` elsewhere.
 */
export interface ListingVerificationView {
  status: 'none' | 'pending' | 'refused' | 'verified';
  documents: VerificationDocumentView[];
  requestedAt: string | null;
  refusalReason: string | null;
  refusedAt: string | null;
  verifiedAt: string | null;
}

/**
 * A verification request waiting for an administrator, as the queue reads it: the listing, its title and host, when it was asked, and
 * the documents sent — what they are, never their bytes, which the administrator reads one by one (feature 106).
 */
export interface VerificationRequestView {
  listingId: string;
  title: string;
  hostId: string;
  requestedAt: string;
  documents: VerificationDocumentView[];
}

/**
 * A verification request as an administrator decides on it (ADR 117): the request, the digest an approval of the decision binds,
 * and the administrators' page where its documents are read. The documents are named, never read here: the assistant that lists the
 * request sends the administrator to the page.
 */
export interface VerificationRequestToDecide extends VerificationRequestView {
  digest: string;
  documentsPage: string;
}

/**
 * A listing as an administrator decides on it (ADR 117): its status, its verification, the digests an approval of a decision on it
 * binds, and the administrators' page where the documents of its request are read.
 */
export interface ListingToModerate {
  listingId: string;
  title: string;
  hostId: string;
  status: string;
  verification: ListingVerificationView;
  /** What an approval of a decision on its verification request binds; `null` with no request pending. */
  verificationDigest: string | null;
  /** What an approval of its reinstatement binds; `null` unless moderation suspended it. */
  reinstatementDigest: string | null;
  documentsPage: string;
}

/** The bytes of a verification document as sent, with their type: what an administrator reads back (feature 106). */
export interface VerificationDocumentFileView {
  type: string;
  bytes: Uint8Array;
}

/** A listing as an event venue, as a screen reads it (the event-venues storm). */
export interface EventVenueView {
  attendees: number;
  sleeps: number;
  eventTypes: string[];
  deposit: number;
}
