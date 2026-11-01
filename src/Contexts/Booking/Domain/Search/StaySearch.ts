import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { DAY_MS, dayOf } from '@Contexts/Booking/Domain/Days';
import { SearchArea, SearchAreaFields } from '@Contexts/Booking/Domain/Search/SearchArea';
import {
  BlankCity,
  DatesNotPaired,
  InvalidDate,
  InvalidGuests,
  InvalidMaxPrice,
  InvalidPets,
  NoNight,
} from '@Contexts/Booking/Domain/Search/SearchExceptions';

/**
 * A search as it arrived: the city, the dates of a stay if given, the guests if given, and the filters. The transport
 * reads the query string as text: the guests and the highest price as numbers, the amenities split on commas, and
 * `pets` as it was written; which of them make a search that makes sense is the domain's to decide.
 */
export interface SearchFields {
  city?: string;
  /** The edges of the area, in degrees: all four or none (ADR 18). */
  south?: number;
  west?: number;
  north?: number;
  east?: number;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  /** The highest nightly price in cents, when given. */
  maxPrice?: number;
  /** The amenities every listing must offer; none when not given. */
  amenities?: string[];
  /** `true`, `false`, or absent (which is `false`), as written. */
  pets?: string;
}

/** The nights asked for: from the check-in up to the night before the check-out. */
export interface StayAsked {
  checkIn: string;
  checkOut: string;
  nights: number;
}

export interface StaySearchDetails {
  /** The city, when the search names one (ADR 18). */
  city?: string;
  /** The box the search is limited to, when it gives one (ADR 18). */
  area?: SearchAreaFields;
  guests: number;
  stay?: StayAsked;
  /** The highest nightly price in cents, when the search gives one. */
  maxPrice?: number;
  /** The amenities every listing must offer, each named once; empty when the search names none. */
  amenities: string[];
  /** Whether a listing must allow pets; false when the search does not ask for it. */
  pets: boolean;
}

/**
 * What a traveller asks for: a city, an area or both (ADR 18), the guests (1 when not given), and optionally the nights
 * of a stay. Every rule of a search that makes sense is checked here, once; the value keeps the city without its
 * surrounding spaces.
 */
export class StaySearch extends ValueObject<StaySearchDetails> {
  static readonly DEFAULT_GUESTS = 1;

  static create(raw: SearchFields): IResult<StaySearch> {
    const city = (raw.city ?? '').trim();
    const area = SearchArea.fromEdges(raw);
    if (area.isFailure()) return Result.fail(area.error);
    // A blank city is no city: a search names one of a city and an area, or both.
    if (city.length === 0 && area.data === undefined) return Result.fail(new BlankCity());

    const place = {
      ...(city.length === 0 ? {} : { city }),
      ...(area.data === undefined ? {} : { area: area.data.details }),
    };

    const guests = raw.guests ?? StaySearch.DEFAULT_GUESTS;
    if (!Number.isInteger(guests) || guests < 1) return Result.fail(new InvalidGuests());

    const { maxPrice } = raw;
    if (maxPrice !== undefined && (!Number.isInteger(maxPrice) || maxPrice < 0)) {
      return Result.fail(new InvalidMaxPrice());
    }

    const pets = StaySearch.petsOf(raw.pets);
    if (pets === undefined) return Result.fail(new InvalidPets());

    const filters = {
      amenities: [...new Set(raw.amenities ?? [])],
      pets,
      ...(maxPrice === undefined ? {} : { maxPrice }),
    };

    const { checkIn, checkOut } = raw;
    if ((checkIn === undefined) !== (checkOut === undefined)) return Result.fail(new DatesNotPaired());

    if (checkIn === undefined || checkOut === undefined) {
      return Result.ok(new StaySearch({ guests, ...place, ...filters }));
    }

    const inDay = dayOf(checkIn);
    const outDay = dayOf(checkOut);
    if (inDay === undefined || outDay === undefined) return Result.fail(new InvalidDate());

    const nights = (outDay - inDay) / DAY_MS;
    if (nights < 1) return Result.fail(new NoNight());

    return Result.ok(new StaySearch({ guests, ...place, stay: { checkIn, checkOut, nights }, ...filters }));
  }

  /** `pets` as written: absent or `false` asks for nothing, `true` asks for the listings that allow pets. */
  private static petsOf(written: string | undefined): boolean | undefined {
    if (written === undefined || written === '' || written === 'false') return false;
    if (written === 'true') return true;
    return undefined;
  }

  private constructor(details: StaySearchDetails) {
    super(details);
  }

  get details(): StaySearchDetails {
    return this.value;
  }
}
