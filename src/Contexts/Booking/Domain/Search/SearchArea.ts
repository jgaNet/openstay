import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  AreaEdgesIncomplete,
  AreaInverted,
  CoordinateNotANumber,
  CoordinateOutOfRange,
} from '@Contexts/Booking/Domain/Search/SearchExceptions';

/** The four edges of a box as the request sent them: text on the wire, absent or blank when not given. */
export interface SearchAreaFields {
  south?: string;
  west?: string;
  north?: string;
  east?: string;
}

/** A box on the map, in degrees: a southern and a northern latitude, a western and an eastern longitude. */
export interface AreaValue {
  south: number;
  west: number;
  north: number;
  east: number;
}

const EDGES = ['south', 'west', 'north', 'east'] as const;
type Edge = (typeof EDGES)[number];

/** A latitude edge is within 90 degrees of the equator, a longitude edge within 180 of the meridian. */
const LIMIT: Record<Edge, number> = { south: 90, north: 90, west: 180, east: 180 };

/**
 * A search area, valid by construction: all four edges are given, each a finite number of degrees within its limit, the
 * south is not above the north and the west is not east of the east. Its edges are inclusive. A search that gives no
 * edge has no area at all, and `from` answers none, not a refusal.
 */
export class SearchArea extends ValueObject<AreaValue> {
  private constructor(value: AreaValue) {
    super(value);
  }

  static from(raw: SearchAreaFields): IResult<SearchArea | undefined> {
    const text: Record<Edge, string | undefined> = {
      south: blank(raw.south),
      west: blank(raw.west),
      north: blank(raw.north),
      east: blank(raw.east),
    };
    const given = EDGES.filter(edge => text[edge] !== undefined);
    if (given.length === 0) return Result.ok(undefined);
    if (given.length < EDGES.length) return Result.fail(new AreaEdgesIncomplete());

    const degrees = {} as AreaValue;
    for (const edge of EDGES) {
      const word = text[edge] as string;
      const value = Number(word);
      if (!Number.isFinite(value)) return Result.fail(new CoordinateNotANumber({ edge, value: word }));
      if (Math.abs(value) > LIMIT[edge]) return Result.fail(new CoordinateOutOfRange({ edge, degrees: value }));
      degrees[edge] = value;
    }
    if (degrees.south > degrees.north || degrees.west > degrees.east) {
      return Result.fail(new AreaInverted({ ...degrees }));
    }
    return Result.ok(new SearchArea(degrees));
  }

  /** The box as plain values, for the port that answers the listings inside it. */
  get fields(): AreaValue {
    return { ...this.value };
  }

  protected equalsValue(a: AreaValue, b: AreaValue): boolean {
    return a.south === b.south && a.west === b.west && a.north === b.north && a.east === b.east;
  }
}

/** The value trimmed, or none when it is absent or blank. */
function blank(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}
