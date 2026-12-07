import { IResult, Result } from '@Architecture/Domain';

import {
  InvalidRoomTypeCapacity,
  InvalidRoomTypeDescription,
  InvalidRoomTypeLanguage,
  InvalidRoomTypeName,
  InvalidRoomTypePrice,
  InvalidUnitCount,
} from './RoomTypeExceptions';

/** What a room type says of itself, each value checked by its rule. */
export interface RoomTypeDetails {
  name: string;
  description: string;
  capacity: number;
}

/** The name (trimmed, 1 to 100 characters, a listing's title), the description (0 to 5,000) and the capacity (1 to 16), checked. */
export function checkRoomType(raw: {
  name: unknown;
  description: unknown;
  capacity: unknown;
}): IResult<RoomTypeDetails> {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || [...name].length > 100) return Result.fail(new InvalidRoomTypeName(raw.name));
  if (typeof raw.description !== 'string' || [...raw.description].length > 5000) {
    return Result.fail(
      new InvalidRoomTypeDescription(typeof raw.description === 'string' ? raw.description.length : 0),
    );
  }
  if (!Number.isInteger(raw.capacity) || (raw.capacity as number) < 1 || (raw.capacity as number) > 16) {
    return Result.fail(new InvalidRoomTypeCapacity(raw.capacity));
  }
  return Result.ok({ name, description: raw.description, capacity: raw.capacity as number });
}

/** A nightly price: a whole number of the currency's minor unit, 100 or more, the floor a listing and a season have. */
export function checkNightlyPrice(raw: unknown): IResult<number> {
  return Number.isInteger(raw) && (raw as number) >= 100
    ? Result.ok(raw as number)
    : Result.fail(new InvalidRoomTypePrice(raw));
}

/** How many units a batch adds or blocks: a whole number, 1 to 50. */
export function checkUnitCount(raw: unknown): IResult<number> {
  return Number.isInteger(raw) && (raw as number) >= 1 && (raw as number) <= 50
    ? Result.ok(raw as number)
    : Result.fail(new InvalidUnitCount(raw));
}

const LANGUAGE_TAG = /^([A-Za-z]{2,3})(?:-([A-Za-z]{2}))?$/;

/**
 * The language the type's name and description are written in, which each of its units takes as its listing's language: a tag of two or
 * three letters, optionally a dash and a two-letter region, kept with the language in lower case and the region in capitals (`fr`,
 * `en-GB`). Left out, null: Listings writes the units in the language of the account that adds them.
 */
export function checkRoomTypeLanguage(raw: unknown): IResult<string | null> {
  if (raw === undefined || raw === null) return Result.ok(null);
  const match = typeof raw === 'string' ? LANGUAGE_TAG.exec(raw.trim()) : null;
  if (!match) return Result.fail(new InvalidRoomTypeLanguage(raw));
  const [, language, region] = match;
  return Result.ok(region ? `${language.toLowerCase()}-${region.toUpperCase()}` : language.toLowerCase());
}
