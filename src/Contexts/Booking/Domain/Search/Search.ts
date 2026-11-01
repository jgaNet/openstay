import { IResult, Result, ValueObject } from '@Architecture/Domain';
import { AMENITIES, AmenityName } from '@SharedKernel/Domain/Amenities';

import {
  DatesNotPaired,
  InvalidDate,
  InvalidGuests,
  InvalidMaxPrice,
  InvalidPets,
  NoNight,
  SearchNeedsCity,
  UnknownFilterAmenity,
} from './SearchExceptions';
import { DAY_MS, parseDay } from '@Contexts/Booking/Domain/Night';

/** A stay: its check-in, its check-out (both UTC midnights) and its nights, from the first to the night before the last. */
export interface Stay {
  checkIn: Date;
  checkOut: Date;
  nights: number;
}

/**
 * What a search narrows the listings by. Each filter only removes listings and never reorders them: a highest
 * nightly price in cents (`null` when none is given), the amenities a listing must have every one of (none when
 * none is named), and whether it must allow pets (`false` filters nothing).
 */
export interface SearchFilters {
  maxPrice: number | null;
  amenities: AmenityName[];
  pets: boolean;
}

/** What a traveller asks for: a city, a stay if one is given, the guests (1 when none is given) and the filters. */
export interface SearchDetails {
  city: string;
  stay: Stay | null;
  guests: number;
  filters: SearchFilters;
}

/**
 * A search that makes sense, validated as a whole. The city is trimmed and matched by the search whatever its
 * case; the dates are both given or neither, and at least one night apart; the guests are at least 1; the highest
 * price is a whole number of cents, 0 or more; each amenity named is on the list, and the pets flag is true or false.
 */
export class Search extends ValueObject<SearchDetails> {
  static create(raw: {
    city?: unknown;
    checkIn?: unknown;
    checkOut?: unknown;
    guests?: unknown;
    maxPrice?: unknown;
    amenities?: unknown;
    pets?: unknown;
  }): IResult<Search> {
    const city = typeof raw.city === 'string' ? raw.city.trim() : '';
    if (!city) return Result.fail(new SearchNeedsCity(raw.city));

    const stay = parseStay(raw.checkIn, raw.checkOut);
    if (stay.isFailure()) return stay;

    const guests = raw.guests === undefined ? 1 : raw.guests;
    if (!Number.isInteger(guests) || (guests as number) < 1) return Result.fail(new InvalidGuests(raw.guests));

    const filters = parseFilters(raw);
    if (filters.isFailure()) return Result.fail(filters.error);

    return Result.ok(new Search({ city, stay: stay.data, guests: guests as number, filters: filters.data }));
  }

  protected equalsValue(a: SearchDetails, b: SearchDetails): boolean {
    return (
      a.city === b.city &&
      a.guests === b.guests &&
      (a.stay === null || b.stay === null
        ? a.stay === b.stay
        : a.stay.checkIn.getTime() === b.stay.checkIn.getTime() &&
          a.stay.checkOut.getTime() === b.stay.checkOut.getTime()) &&
      a.filters.maxPrice === b.filters.maxPrice &&
      a.filters.pets === b.filters.pets &&
      a.filters.amenities.length === b.filters.amenities.length &&
      a.filters.amenities.every((name, i) => name === b.filters.amenities[i])
    );
  }
}

function parseFilters(raw: { maxPrice?: unknown; amenities?: unknown; pets?: unknown }): IResult<SearchFilters> {
  const maxPrice = parseMaxPrice(raw.maxPrice);
  if (maxPrice.isFailure()) return Result.fail(maxPrice.error);
  const amenities = parseAmenities(raw.amenities);
  if (amenities.isFailure()) return Result.fail(amenities.error);
  const pets = parsePets(raw.pets);
  if (pets.isFailure()) return Result.fail(pets.error);
  return Result.ok({ maxPrice: maxPrice.data, amenities: amenities.data, pets: pets.data });
}

/** Not given: no highest price. Given: a whole number of cents, 0 or more, as text from a query or as a number. */
function parseMaxPrice(raw: unknown): IResult<number | null> {
  if (raw === undefined) return Result.ok(null);
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value < 0) return Result.fail(new InvalidMaxPrice(raw));
  return Result.ok(value);
}

/** Not given: no amenity. Given: comma-separated names, each on the list; a name repeated is read once. */
function parseAmenities(raw: unknown): IResult<AmenityName[]> {
  if (raw === undefined) return Result.ok([]);
  if (typeof raw !== 'string') return Result.fail(new UnknownFilterAmenity(raw));

  const names: AmenityName[] = [];
  for (const each of raw.split(',').map(name => name.trim())) {
    if (!(AMENITIES as readonly string[]).includes(each)) return Result.fail(new UnknownFilterAmenity(each));
    if (!names.includes(each as AmenityName)) names.push(each as AmenityName);
  }
  return Result.ok(names);
}

/** Not given, or `false`: no filter. `true`: the listings that allow pets. Anything else is refused. */
function parsePets(raw: unknown): IResult<boolean> {
  if (raw === undefined || raw === 'false') return Result.ok(false);
  if (raw === 'true') return Result.ok(true);
  return Result.fail(new InvalidPets(raw));
}

function parseStay(checkIn: unknown, checkOut: unknown): IResult<Stay | null> {
  if (checkIn === undefined && checkOut === undefined) return Result.ok(null);
  if (checkIn === undefined || checkOut === undefined) return Result.fail(new DatesNotPaired(checkIn, checkOut));

  const from = parseDay(checkIn);
  if (!from) return Result.fail(new InvalidDate(checkIn));
  const to = parseDay(checkOut);
  if (!to) return Result.fail(new InvalidDate(checkOut));

  const nights = (to.getTime() - from.getTime()) / DAY_MS;
  if (nights < 1) return Result.fail(new NoNight(checkIn, checkOut));
  return Result.ok({ checkIn: from, checkOut: to, nights });
}
