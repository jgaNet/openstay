import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  InvalidLatitude,
  InvalidLongitude,
  PartialArea,
  SouthAboveNorth,
  WestEastOfEast,
} from '@Contexts/Booking/Domain/Search/SearchExceptions';

/** The four edges of a box, in degrees, as a search gives them; each is absent when the search does not give it. */
export interface SearchEdges {
  south?: number;
  west?: number;
  north?: number;
  east?: number;
}

export interface SearchAreaFields {
  south: number;
  west: number;
  north: number;
  east: number;
}

/**
 * A box of the map a search is limited to: the southern and northern latitudes and the western and eastern longitudes,
 * in degrees, its edges inside it (ADR 18). A search gives all four edges or none. Each latitude is from −90 to 90 and
 * each longitude from −180 to 180; the south is not above the north, and the west is not east of the east.
 */
export class SearchArea extends ValueObject<SearchAreaFields> {
  /** The box the edges give, or none when they give no edge at all; a box with some of its edges and not all is refused. */
  static fromEdges({ south, west, north, east }: SearchEdges): IResult<SearchArea | undefined> {
    if ([south, west, north, east].every(edge => edge === undefined)) return Result.ok(undefined);
    if (south === undefined || west === undefined || north === undefined || east === undefined) {
      return Result.fail(new PartialArea());
    }

    if (!isInRange(south, 90) || !isInRange(north, 90)) return Result.fail(new InvalidLatitude());
    if (!isInRange(west, 180) || !isInRange(east, 180)) return Result.fail(new InvalidLongitude());
    if (south > north) return Result.fail(new SouthAboveNorth());
    if (west > east) return Result.fail(new WestEastOfEast());

    return Result.ok(new SearchArea({ south, west, north, east }));
  }

  private constructor(fields: SearchAreaFields) {
    super(fields);
  }

  get details(): SearchAreaFields {
    return this.value;
  }

  protected equalsValue(a: SearchAreaFields, b: SearchAreaFields): boolean {
    return a.south === b.south && a.west === b.west && a.north === b.north && a.east === b.east;
  }
}

function isInRange(value: number, limit: number): boolean {
  return Number.isFinite(value) && value >= -limit && value <= limit;
}
