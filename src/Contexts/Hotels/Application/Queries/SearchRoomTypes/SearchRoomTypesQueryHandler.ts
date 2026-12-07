import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IUnitListings } from '@Contexts/Hotels/Application/Ports/IUnitListings';
import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { IEstablishmentQueries } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';
import { RoomTypeSearchView, roomTypeIn } from '@Contexts/Hotels/Domain/Establishment/ReadModels';
import { freeUnits } from '@Contexts/Hotels/Domain/Nights';
import { roomTypeSearchOf } from '@Contexts/Hotels/Domain/RoomTypeSearch';

/** What a traveller gave: the raw values of the search, checked by the domain. */
export type SearchRoomTypesQuery = {
  city?: unknown;
  south?: unknown;
  west?: unknown;
  north?: unknown;
  east?: unknown;
  from?: unknown;
  to?: unknown;
  guests?: unknown;
  /** The reader's `Accept-Language`, as it came: each type's name and description are in its best match (ADR 126). */
  acceptLanguage?: string | null;
};

/**
 * The room types of the published establishments of a place — a city, an area of the map, or both (the establishment-location storm) —
 * that take the guests in one unit and have at least one unit free on every
 * night of the stay — a unit whose listing is published and whose calendar gives every night now, as Listings and Booking say it
 * (UnitListings, UnitNights). In the order the queries port states; each with the number of its free units and its cover. Anyone reads
 * it; the site mixes it with the homes of SearchListings.
 */
export class SearchRoomTypesQueryHandler extends QueryHandler<
  IEstablishmentQueries,
  SearchRoomTypesQuery,
  IResult<RoomTypeSearchView[]>
> {
  constructor(
    queries: IEstablishmentQueries,
    private readonly listings: IUnitListings,
    private readonly nights: IUnitNights,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(query: SearchRoomTypesQuery, _: ExecutionContext): Promise<IResult<RoomTypeSearchView[]>> {
    const search = roomTypeSearchOf(query);
    if (search.isFailure()) return Result.fail(search.error);

    const { city, area, nights, guests } = search.data;
    const at = this.clock();
    const found: RoomTypeSearchView[] = [];
    for (const type of await this.queries.findPublishedRoomTypes({ city, area }, guests)) {
      const listings = await this.listings.findMany(type.unitIds);
      const bookable = new Set(listings.filter(each => each.status === 'published').map(each => each.id));
      const states = await this.nights.statesOf([...bookable], nights.list(), at);
      const free = freeUnits(type.unitIds, states, bookable);
      if (free.length === 0) continue;

      const cover = type.unitIds
        .map(unitId => listings.find(each => each.id === unitId)?.coverPhotoUrl ?? null)
        .find(url => url !== null);
      const text = roomTypeIn(type, query.acceptLanguage);
      found.push({
        id: type.id,
        establishmentId: type.establishmentId,
        establishmentName: type.establishmentName,
        city: type.city,
        country: type.country,
        location: type.location,
        name: text.name,
        description: text.description,
        capacity: type.capacity,
        nightlyPrice: type.nightlyPrice,
        currency: type.currency,
        freeUnits: free.length,
        coverPhotoUrl: cover ?? null,
        language: text.language,
      });
    }
    return Result.ok(found);
  }
}
