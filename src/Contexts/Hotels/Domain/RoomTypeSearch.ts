import { IResult, Result } from '@Architecture/Domain';

import {
  AreaEdgesPartial,
  InvalidCoordinate,
  InvalidRoomTypeSearch,
  SouthAboveNorth,
  WestEastOfEast,
} from './HotelsExceptions';
import { Nights } from './Nights';

/** A box of the map, in degrees: its southern and northern latitudes, its western and eastern longitudes. Its edges are inside it. */
export interface RoomTypeArea {
  south: number;
  west: number;
  north: number;
  east: number;
}

/**
 * What a traveller searches room types by: a city (trimmed), an area of the map, or both (the establishment-location storm: as the homes
 * are searched); the nights of the stay; and the guests one unit takes (1 when not said). The city is null when the search names none,
 * the area null when it names none.
 */
export interface RoomTypeSearch {
  city: string | null;
  area: RoomTypeArea | null;
  nights: Nights;
  guests: number;
}

const LATITUDE_MAX = 90;
const LONGITUDE_MAX = 180;

/**
 * The search, from the raw values the traveller gave; a search that makes no sense is refused by name. A city, when given, is not blank;
 * an area has all four edges or none, each a number of degrees in range, as text from a query or as a number, the south not above the
 * north and the west not east of the east, each refused by the name the search of homes gives it; a search names a city, an area, or
 * both, and one that names neither is refused as it always was.
 */
export function roomTypeSearchOf(raw: {
  city?: unknown;
  south?: unknown;
  west?: unknown;
  north?: unknown;
  east?: unknown;
  from?: unknown;
  to?: unknown;
  guests?: unknown;
}): IResult<RoomTypeSearch> {
  const city = raw.city === undefined ? null : typeof raw.city === 'string' ? raw.city.trim() : '';
  if (city === '') return Result.fail(new InvalidRoomTypeSearch('city', raw.city));
  const area = areaOf(raw);
  if (area.isFailure()) return Result.fail(area.error);
  if (city === null && area.data === null) return Result.fail(new InvalidRoomTypeSearch('city', raw.city));
  const guests = raw.guests === undefined ? 1 : raw.guests;
  if (!Number.isInteger(guests) || (guests as number) < 1)
    return Result.fail(new InvalidRoomTypeSearch('guests', raw.guests));
  const nights = Nights.create({ from: raw.from, to: raw.to });
  if (nights.isFailure()) return Result.fail(nights.error);
  return Result.ok({ city, area: area.data, nights: nights.data, guests: guests as number });
}

/** Not given: no area. Given: all four edges, each in range, the south not above the north and the west not east of the east. */
function areaOf(raw: {
  south?: unknown;
  west?: unknown;
  north?: unknown;
  east?: unknown;
}): IResult<RoomTypeArea | null> {
  const edges = [raw.south, raw.west, raw.north, raw.east];
  if (edges.every(edge => edge === undefined)) return Result.ok(null);
  if (edges.some(edge => edge === undefined)) return Result.fail(new AreaEdgesPartial(raw));

  const south = degreesOf(raw.south, LATITUDE_MAX);
  if (south === null) return Result.fail(new InvalidCoordinate('south', raw.south));
  const north = degreesOf(raw.north, LATITUDE_MAX);
  if (north === null) return Result.fail(new InvalidCoordinate('north', raw.north));
  const west = degreesOf(raw.west, LONGITUDE_MAX);
  if (west === null) return Result.fail(new InvalidCoordinate('west', raw.west));
  const east = degreesOf(raw.east, LONGITUDE_MAX);
  if (east === null) return Result.fail(new InvalidCoordinate('east', raw.east));

  if (south > north) return Result.fail(new SouthAboveNorth(south, north));
  if (west > east) return Result.fail(new WestEastOfEast(west, east));
  return Result.ok({ south, west, north, east });
}

/** A number of degrees from minus the limit to the limit, as a number or as text; anything else is null. */
function degreesOf(raw: unknown, limit: number): number | null {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  return Number.isFinite(value) && Math.abs(value) <= limit ? value : null;
}
