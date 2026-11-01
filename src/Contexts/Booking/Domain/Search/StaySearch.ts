import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  CityMissing,
  GuestsOutOfRange,
  StayDateInvalid,
  StayDatesIncomplete,
  StayHasNoNight,
} from '@Contexts/Booking/Domain/Search/SearchExceptions';

/** What a search gives, as the request sent it: whether each value is allowed is the search's to say. */
export interface StaySearchFields {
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
  city: string;
  stay?: Stay;
  guests: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

/**
 * A search for places to stay, valid by construction: a city (not blank, matched whatever its case), an
 * optional stay (both dates or neither; at least one night) and a number of guests (1 when not given).
 * A search that makes no sense is refused here, with the rule's name, and never reaches a query.
 */
export class StaySearch extends ValueObject<StaySearchValue> {
  private constructor(value: StaySearchValue) {
    super(value);
  }

  static from(raw: StaySearchFields): IResult<StaySearch> {
    const city = (raw.city ?? '').trim();
    if (city.length < 1) return Result.fail(new CityMissing());

    const hasCheckIn = raw.checkIn !== undefined;
    const hasCheckOut = raw.checkOut !== undefined;
    if (hasCheckIn !== hasCheckOut) return Result.fail(new StayDatesIncomplete());

    let stay: Stay | undefined;
    if (hasCheckIn && hasCheckOut) {
      const checkIn = dayOf(raw.checkIn as string);
      if (!checkIn) return Result.fail(new StayDateInvalid({ date: raw.checkIn as string }));
      const checkOut = dayOf(raw.checkOut as string);
      if (!checkOut) return Result.fail(new StayDateInvalid({ date: raw.checkOut as string }));

      const nights = (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / MS_PER_DAY;
      if (nights < 1) return Result.fail(new StayHasNoNight({ checkIn, checkOut }));
      stay = { checkIn, checkOut, nights };
    }

    const guests = raw.guests ?? 1;
    if (!Number.isInteger(guests) || guests < 1) return Result.fail(new GuestsOutOfRange({ guests }));

    return Result.ok(new StaySearch({ city, stay, guests }));
  }

  get city(): string {
    return this.value.city;
  }

  get stay(): Stay | undefined {
    return this.value.stay;
  }

  get guests(): number {
    return this.value.guests;
  }
}

/** The day a YYYY-MM-DD string names, when it names a real one; undefined otherwise (2026-02-30 is not a day). */
function dayOf(text: string): string | undefined {
  if (!DAY.test(text)) return undefined;
  const time = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== text) return undefined;
  return text;
}
