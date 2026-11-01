import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { DatesNotPaired, InvalidDate, InvalidGuests, NoNight, SearchNeedsCity } from './SearchExceptions';
import { DAY_MS, parseDay } from '@Contexts/Booking/Domain/Night';

/** A stay: its check-in, its check-out (both UTC midnights) and its nights, from the first to the night before the last. */
export interface Stay {
  checkIn: Date;
  checkOut: Date;
  nights: number;
}

/** What a traveller asks for: a city, a stay if one is given, and the guests (1 when none is given). */
export interface SearchDetails {
  city: string;
  stay: Stay | null;
  guests: number;
}

/**
 * A search that makes sense, validated as a whole. The city is trimmed and matched by the search whatever its
 * case; the dates are both given or neither, and at least one night apart; the guests are at least 1.
 */
export class Search extends ValueObject<SearchDetails> {
  static create(raw: { city?: unknown; checkIn?: unknown; checkOut?: unknown; guests?: unknown }): IResult<Search> {
    const city = typeof raw.city === 'string' ? raw.city.trim() : '';
    if (!city) return Result.fail(new SearchNeedsCity(raw.city));

    const stay = parseStay(raw.checkIn, raw.checkOut);
    if (stay.isFailure()) return stay;

    const guests = raw.guests === undefined ? 1 : raw.guests;
    if (!Number.isInteger(guests) || (guests as number) < 1) return Result.fail(new InvalidGuests(raw.guests));

    return Result.ok(new Search({ city, stay: stay.data, guests: guests as number }));
  }

  protected equalsValue(a: SearchDetails, b: SearchDetails): boolean {
    return (
      a.city === b.city &&
      a.guests === b.guests &&
      (a.stay === null || b.stay === null
        ? a.stay === b.stay
        : a.stay.checkIn.getTime() === b.stay.checkIn.getTime() &&
          a.stay.checkOut.getTime() === b.stay.checkOut.getTime())
    );
  }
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
