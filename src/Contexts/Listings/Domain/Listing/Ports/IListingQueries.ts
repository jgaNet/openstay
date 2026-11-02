import { AmenityName } from '@SharedKernel/Domain/Amenities';

import { ListingView, NightlyPrice } from '@Contexts/Listings/Domain/Listing/ListingReadModels';

/**
 * What a search narrows the published listings by. Each filter only removes listings: a highest nightly price
 * (`null` for none, in cents), the amenities a listing must have every one of, and whether it must allow pets.
 */
export interface ListingFilters {
  maxNightlyPrice: number | null;
  amenities: AmenityName[];
  petsAllowed: boolean;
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
}

/** The listings as read models, for the screens and for other contexts that ask. Never an aggregate. */
export interface IListingQueries {
  /** The listing with this id, in whatever state it is, or null when there is none. */
  findView(id: string): Promise<ListingView | null>;
  /** The host's listings in every state, the most recently created first. */
  findByHost(hostId: string): Promise<ListingView[]>;
  /**
   * The host's listings and the listings of the organisations given, each once, in every state, the most recently created
   * first: what an account reads of its own, and of the organisations it is a member of.
   */
  findByHostOrOrganisations(hostId: string, organisationIds: string[]): Promise<ListingView[]>;
  /**
   * The published listings of the place (a city, whatever its case, and an area, its edges inclusive; a listing with
   * no location is never in an area) that take that many guests and pass the filters, in the stated order: the lowest
   * nightly price first, then the listing first published, then by id. The same for everyone. The filters and the
   * place remove listings and never reorder them.
   */
  findPublished(place: ListingPlace, guests: number, filters: ListingFilters): Promise<ListingView[]>;
  /**
   * The price of each night from `from` up to `to` (not included), in date order: the season's price where a season
   * prices the night, the listing's nightly price where none does. `null` when there is no listing with that id. The
   * range is the caller's to have checked (a day to a later one).
   */
  findNightlyPrices(listingId: string, from: string, to: string): Promise<NightlyPrice[] | null>;
  /** The ids of the listings an organisation holds, in the order they were created; none when it holds none. */
  findIdsByOrganisation(organisationId: string): Promise<string[]>;
}
