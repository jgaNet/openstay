import { IResult, Result } from '@Architecture/Domain';

import { InvalidRoomTypeSearch } from './HotelsExceptions';
import { Nights } from './Nights';

/** What a traveller searches room types by: a city (trimmed), the nights of the stay, and the guests one unit takes (1 when not said). */
export interface RoomTypeSearch {
  city: string;
  nights: Nights;
  guests: number;
}

/** The search, from the raw values the traveller gave; a search that makes no sense is refused by name. */
export function roomTypeSearchOf(raw: {
  city?: unknown;
  from?: unknown;
  to?: unknown;
  guests?: unknown;
}): IResult<RoomTypeSearch> {
  const city = typeof raw.city === 'string' ? raw.city.trim() : '';
  if (!city) return Result.fail(new InvalidRoomTypeSearch('city', raw.city));
  const guests = raw.guests === undefined ? 1 : raw.guests;
  if (!Number.isInteger(guests) || (guests as number) < 1)
    return Result.fail(new InvalidRoomTypeSearch('guests', raw.guests));
  const nights = Nights.create({ from: raw.from, to: raw.to });
  if (nights.isFailure()) return Result.fail(nights.error);
  return Result.ok({ city, nights: nights.data, guests: guests as number });
}
