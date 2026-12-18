import { AmenityName } from '@SharedKernel/Domain/Amenities';

import { ListingChangeView } from '@Contexts/Listings/Domain/Listing/ListingChange';
import {
  ListingTranslationView,
  ListingVerificationView,
  ListingView,
  VerificationDocumentFileView,
  VerificationRequestView,
} from '@Contexts/Listings/Domain/Listing/ListingReadModels';

/**
 * What a search narrows the published listings by. Each filter only removes listings: a highest nightly price
 * (`null` for none, in cents), the amenities and the settings a listing must have every one of, and whether it must allow pets.
 */
export interface ListingFilters {
  /** Only the listings priced in this currency; `null` for every currency (ADR 86). */
  currency: string | null;
  /** The highest nightly price, in the search's currency (the euro when none is asked): only listings in it are kept. */
  maxNightlyPrice: number | null;
  amenities: AmenityName[];
  /** The settings a listing must have every one of (ADR 122); none filters nothing. */
  settings: string[];
  petsAllowed: boolean;
  /** Only the listings offered for nothing (the free-hosting storm); `false` filters nothing. */
  free?: boolean;
  /** Only the event venues (the event-venues storm); `false` filters nothing. */
  venues?: boolean;
  /** Only the venues that take this event type (the event-venues storm); `null` or left out filters nothing. */
  eventType?: string | null;
}

/**
 * A box of the map, in degrees: its southern and northern latitudes and its western and eastern longitudes. Its
 * edges are inside it: a listing placed on an edge is in the box.
 */
export interface ListingArea {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** Where a search looks: a city (whatever its case), an area of the map, or both. Each one given narrows the search. */
export interface ListingPlace {
  city: string | null;
  area: ListingArea | null;
  /**
   * The listings of a country whose postal code starts with one of the prefixes (a region's départements), or none: a listing whose
   * address gave no postal code is never in it. Not given, the postal code is not read.
   */
  postalCodes?: { country: string; prefixes: string[] } | null;
}

/**
 * Who a listing's point is answered to (ADR 115): `anyone` reads a home's point moved by at most a hundred metres and a unit's exactly;
 * its `host` (or a member of its organisation) reads it exactly.
 */
export type LocationReader = 'anyone' | 'host';

/**
 * The listings as read models, for the screens and for other contexts that ask. Never an aggregate. Each answers a listing's point as
 * anyone reads it (ADR 115), unless it says otherwise; an area is always matched against the point its host set.
 */
export interface IListingQueries {
  /**
   * The listing with this id, in whatever state it is, or null when there is none. Its title and description are in the
   * language the reader's `Accept-Language` matches best, the default when none does (or none is given). Its point is answered to
   * `reader`, `anyone` when none is given.
   */
  findView(id: string, acceptLanguage?: string | null, reader?: LocationReader): Promise<ListingView | null>;
  /** Every language the listing has text in, the default included, in alphabetical order of tags; none when there is no listing. */
  findTranslations(listingId: string): Promise<ListingTranslationView[]>;
  /** The host's listings in every state, the most recently created first. */
  findByHost(hostId: string): Promise<ListingView[]>;
  /** The ids of every account that hosts a listing that is not archived, each once (ADR 133). */
  findHostIds(): Promise<string[]>;
  /**
   * The host's listings and the listings of the organisations given, each once, in every state, the most recently created
   * first: what an account reads of its own, and of the organisations it is a member of; their points exactly, as their host reads them
   * (ADR 115).
   */
  findByHostOrOrganisations(hostId: string, organisationIds: string[]): Promise<ListingView[]>;
  /**
   * The published listings of the place (a city, whatever its case, and an area, its edges inclusive; a listing with
   * no location is never in an area) that take that many guests and pass the filters, in the stated order: by currency, in the order of its code (ADR 86), then the lowest
   * nightly price first, then the listing first published, then by id. The same for everyone. The filters and the
   * place remove listings and never reorder them. A listing kept out of the search on its own (a unit of a room type, ADR 109) is never
   * found.
   */
  findPublished(
    place: ListingPlace,
    guests: number,
    filters: ListingFilters,
    acceptLanguage?: string | null,
  ): Promise<ListingView[]>;
  /** The ids of the listings an organisation holds, in the order they were created; none when it holds none. */
  findIdsByOrganisation(organisationId: string): Promise<string[]>;
  /** Where the listing's verification stands, its documents in the order sent; null when there is no listing (feature 106). */
  findVerification(listingId: string): Promise<ListingVerificationView | null>;
  /** The listing's own changes, oldest first, as its history stores them (ADR 167); none for a listing that is not there. */
  findChanges(listingId: string): Promise<ListingChangeView[]>;
  /** Every verification request pending, the oldest request first, then by listing id (feature 106). */
  findPendingVerificationRequests(): Promise<VerificationRequestView[]>;
  /** The bytes of a document the listing holds, with their type; null when the listing or the document is not there, or was discarded (feature 106). */
  findVerificationDocumentFile(listingId: string, documentId: string): Promise<VerificationDocumentFileView | null>;
  /** The names of the list of settings as it stands (ADR 124): the shared list, then the ones administrators accepted. */
  settingNames(): Promise<string[]>;
}
