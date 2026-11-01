import { IResult, Result, ValueObject } from '@Architecture/Domain';
import { AmenityName, isAmenityName } from '@SharedKernel/Domain';

import {
  AmenityFilterUnknown,
  MaxPriceInvalid,
  PetsFilterInvalid,
} from '@Contexts/Booking/Domain/Search/SearchExceptions';

/**
 * What a search narrows by, as the request sent it: every value is text on the wire. A value that is absent or
 * blank is no filter at all.
 */
export interface SearchFiltersFields {
  /** The highest nightly price, in cents. */
  maxPrice?: string;
  /** Amenities separated by commas: a listing must have every one of them. */
  amenities?: string;
  /** `true` keeps the listings that allow pets; `false` or absent filters nothing. */
  pets?: string;
}

export interface SearchFiltersValue {
  maxNightlyPrice?: number;
  amenities: AmenityName[];
  pets: boolean;
}

/**
 * The filters of a search, valid by construction: a highest price that is a whole number of cents from 0 up, amenities
 * each of the list the application offers (named once, in the order asked), and whether pets are asked for. A filter
 * only removes listings; it never changes their order. A filter that makes no sense is refused here, with the rule's name.
 */
export class SearchFilters extends ValueObject<SearchFiltersValue> {
  private constructor(value: SearchFiltersValue) {
    super(value);
  }

  static from(raw: SearchFiltersFields): IResult<SearchFilters> {
    let maxNightlyPrice: number | undefined;
    const maxPrice = blank(raw.maxPrice);
    if (maxPrice !== undefined) {
      const cents = Number(maxPrice);
      if (!/^\d+$/.test(maxPrice) || !Number.isSafeInteger(cents)) {
        return Result.fail(new MaxPriceInvalid({ maxPrice }));
      }
      maxNightlyPrice = cents;
    }

    const amenities: AmenityName[] = [];
    const asked = blank(raw.amenities);
    if (asked !== undefined) {
      for (const part of asked.split(',')) {
        const name = part.trim();
        if (!isAmenityName(name)) return Result.fail(new AmenityFilterUnknown({ amenity: name }));
        if (!amenities.includes(name)) amenities.push(name);
      }
    }

    const pets = blank(raw.pets);
    if (pets !== undefined && pets !== 'true' && pets !== 'false') {
      return Result.fail(new PetsFilterInvalid({ pets }));
    }

    return Result.ok(new SearchFilters({ maxNightlyPrice, amenities, pets: pets === 'true' }));
  }

  /** The filters as plain values, for the port that answers the listings that pass them. */
  get fields(): SearchFiltersValue {
    return { maxNightlyPrice: this.value.maxNightlyPrice, amenities: [...this.value.amenities], pets: this.value.pets };
  }

  protected equalsValue(a: SearchFiltersValue, b: SearchFiltersValue): boolean {
    return (
      a.maxNightlyPrice === b.maxNightlyPrice &&
      a.pets === b.pets &&
      a.amenities.length === b.amenities.length &&
      a.amenities.every((name, index) => name === b.amenities[index])
    );
  }
}

/** The value trimmed, or none when it is absent or blank. */
function blank(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}
