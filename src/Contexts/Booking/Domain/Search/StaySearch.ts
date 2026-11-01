import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  BlankCity,
  DatesNotPaired,
  InvalidDate,
  InvalidGuests,
  NoNight,
} from '@Contexts/Booking/Domain/Search/SearchExceptions';

/** A search as it arrived: the city, the dates of a stay if given, and the guests if given. */
export interface SearchFields {
  city?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
}

/** The nights asked for: from the check-in up to the night before the check-out. */
export interface StayAsked {
  checkIn: string;
  checkOut: string;
  nights: number;
}

export interface StaySearchDetails {
  city: string;
  guests: number;
  stay?: StayAsked;
}

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What a traveller asks for: a city, the guests (1 when not given), and optionally the nights of a stay. Every rule
 * of a search that makes sense is checked here, once; the value keeps the city without its surrounding spaces.
 */
export class StaySearch extends ValueObject<StaySearchDetails> {
  static readonly DEFAULT_GUESTS = 1;

  static create(raw: SearchFields): IResult<StaySearch> {
    const city = (raw.city ?? '').trim();
    if (city.length === 0) return Result.fail(new BlankCity());

    const guests = raw.guests ?? StaySearch.DEFAULT_GUESTS;
    if (!Number.isInteger(guests) || guests < 1) return Result.fail(new InvalidGuests());

    const { checkIn, checkOut } = raw;
    if ((checkIn === undefined) !== (checkOut === undefined)) return Result.fail(new DatesNotPaired());

    if (checkIn === undefined || checkOut === undefined) {
      return Result.ok(new StaySearch({ city, guests }));
    }

    const inDay = toDay(checkIn);
    const outDay = toDay(checkOut);
    if (inDay === undefined || outDay === undefined) return Result.fail(new InvalidDate());

    const nights = (outDay - inDay) / DAY_MS;
    if (nights < 1) return Result.fail(new NoNight());

    return Result.ok(new StaySearch({ city, guests, stay: { checkIn, checkOut, nights } }));
  }

  private constructor(details: StaySearchDetails) {
    super(details);
  }

  get details(): StaySearchDetails {
    return this.value;
  }
}

/** The day a YYYY-MM-DD string names, in milliseconds, or undefined when it names no real day. */
function toDay(text: string): number | undefined {
  if (!DATE.test(text)) return undefined;
  const day = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== text) return undefined;
  return day;
}
