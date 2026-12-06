import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidRoomCount } from './ListingExceptions';

/** How a place is laid out: its bedrooms, its beds and its bathrooms, each a count or `null` while the host has not said. */
export interface RoomsDetails {
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
}

type RoomField = keyof RoomsDetails;
const FIELDS: readonly RoomField[] = ['bedrooms', 'beds', 'bathrooms'];

/**
 * The rooms of a place, as its host counts them: each a whole number from 0 to 50, or not said yet. A studio has 0 bedrooms; a
 * count that is not a whole number in that range is refused, naming the count.
 */
export class Rooms extends ValueObject<RoomsDetails> {
  static readonly MAX = 50;

  /** The counts given; a count left out (`undefined`) or `null` is not said. */
  static create(raw: { [K in RoomField]?: unknown }): IResult<Rooms> {
    const details: RoomsDetails = { bedrooms: null, beds: null, bathrooms: null };
    for (const field of FIELDS) {
      const value = raw[field];
      if (value === undefined || value === null) continue;
      if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > Rooms.MAX) {
        return Result.fail(new InvalidRoomCount(field, value));
      }
      details[field] = value as number;
    }
    return Result.ok(new Rooms(details));
  }

  /** The rooms of a listing until its host counts them: none said. */
  static unset(): Rooms {
    return new Rooms({ bedrooms: null, beds: null, bathrooms: null });
  }

  /** These counts, and for each one not said here, the one `current` says: what a description that leaves a count out keeps. */
  over(current: Rooms): Rooms {
    return new Rooms({
      bedrooms: this.value.bedrooms ?? current.value.bedrooms,
      beds: this.value.beds ?? current.value.beds,
      bathrooms: this.value.bathrooms ?? current.value.bathrooms,
    });
  }

  /** Whether every count is said. */
  get complete(): boolean {
    return FIELDS.every(field => this.value[field] !== null);
  }

  protected equalsValue(a: RoomsDetails, b: RoomsDetails): boolean {
    return FIELDS.every(field => a[field] === b[field]);
  }

  private constructor(details: RoomsDetails) {
    super(details);
  }
}
