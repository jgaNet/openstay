import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { IncompleteStay, InvalidGuests, MissingCity } from '@Contexts/Booking/Domain/Search/SearchExceptions';
import { Stay } from '@Contexts/Booking/Domain/Search/Stay';

/** What a traveller asks of a search, as the request gives it. */
export type SearchRequest = { city?: string; checkIn?: string; checkOut?: string; guests?: number };

type Criteria = { city: string; stay: Stay | null; guests: number };

/**
 * A search that makes sense: a city, a stay or none, a number of guests (1 when not given).
 * Every rule on what a search may ask is here; the transport only checks the types.
 */
export class SearchCriteria extends ValueObject<Criteria> {
  static create({ city, checkIn, checkOut, guests = 1 }: SearchRequest): IResult<SearchCriteria> {
    const name = (city ?? '').trim();
    if (!name) return Result.fail(new MissingCity(city));
    if (!Number.isInteger(guests) || guests < 1) return Result.fail(new InvalidGuests(guests));

    const given = (date?: string) => date !== undefined && date !== '';
    if (given(checkIn) !== given(checkOut)) return Result.fail(new IncompleteStay(checkIn, checkOut));
    if (!given(checkIn)) return Result.ok(new SearchCriteria({ city: name, stay: null, guests }));

    const stay = Stay.create(checkIn!, checkOut!);
    if (stay.isFailure()) return stay;
    return Result.ok(new SearchCriteria({ city: name, stay: stay.data, guests }));
  }

  get city(): string {
    return this.value.city;
  }

  get stay(): Stay | null {
    return this.value.stay;
  }

  get guests(): number {
    return this.value.guests;
  }

  protected equalsValue(a: Criteria, b: Criteria): boolean {
    const sameStay = a.stay === null || b.stay === null ? a.stay === b.stay : a.stay.equals(b.stay);
    return a.city === b.city && a.guests === b.guests && sameStay;
  }
}
