import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { dayOf, nightsBetween } from '@Contexts/Booking/Domain/Day';
import {
  GuestsOutOfRange,
  PlaceMissing,
  StayDateInvalid,
  StayDatesIncomplete,
  StayHasNoNight,
} from '@Contexts/Booking/Domain/Search/SearchExceptions';
import { AreaValue, SearchArea, SearchAreaFields } from '@Contexts/Booking/Domain/Search/SearchArea';

/** What a search gives, as the request sent it: whether each value is allowed is the search's to say. */
export interface StaySearchFields extends SearchAreaFields {
  city?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
}

/** A stay: its check-in, its check-out (both YYYY-MM-DD) and its nights, from the check-in up to the night before the check-out. */
export interface Stay {
  checkIn: string;
  checkOut: string;
  nights: number;
}

export interface StaySearchValue {
  /** The city, matched whatever its case; absent when the search is by area alone. */
  city?: string;
  /** The box the places are searched in, its edges inclusive; absent when the search names a city only. */
  area?: AreaValue;
  stay?: Stay;
  guests: number;
}

/**
 * A search for places to stay, valid by construction: a city (not blank, matched whatever its case) or an area (a
 * box of four edges, see SearchArea), or both; an optional stay (both dates or neither; at least one night) and a
 * number of guests (1 when not given). A search that makes no sense is refused here, with the rule's name, and never
 * reaches a query.
 */
export class StaySearch extends ValueObject<StaySearchValue> {
  private constructor(value: StaySearchValue) {
    super(value);
  }

  static from(raw: StaySearchFields): IResult<StaySearch> {
    const city = (raw.city ?? '').trim();
    const area = SearchArea.from(raw);
    if (area.isFailure()) return Result.fail(area.error);
    if (city.length < 1 && area.data === undefined) return Result.fail(new PlaceMissing());

    const hasCheckIn = raw.checkIn !== undefined;
    const hasCheckOut = raw.checkOut !== undefined;
    if (hasCheckIn !== hasCheckOut) return Result.fail(new StayDatesIncomplete());

    let stay: Stay | undefined;
    if (hasCheckIn && hasCheckOut) {
      const checkIn = dayOf(raw.checkIn as string);
      if (!checkIn) return Result.fail(new StayDateInvalid({ date: raw.checkIn as string }));
      const checkOut = dayOf(raw.checkOut as string);
      if (!checkOut) return Result.fail(new StayDateInvalid({ date: raw.checkOut as string }));

      const nights = nightsBetween(checkIn, checkOut);
      if (nights < 1) return Result.fail(new StayHasNoNight({ checkIn, checkOut }));
      stay = { checkIn, checkOut, nights };
    }

    const guests = raw.guests ?? 1;
    if (!Number.isInteger(guests) || guests < 1) return Result.fail(new GuestsOutOfRange({ guests }));

    return Result.ok(
      new StaySearch({
        city: city.length > 0 ? city : undefined,
        area: area.data?.fields,
        stay,
        guests,
      }),
    );
  }

  get city(): string | undefined {
    return this.value.city;
  }

  get area(): AreaValue | undefined {
    return this.value.area;
  }

  get stay(): Stay | undefined {
    return this.value.stay;
  }

  get guests(): number {
    return this.value.guests;
  }
}
