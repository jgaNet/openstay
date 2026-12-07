import { IResult, Result } from '@Architecture/Domain';
import { normaliseLanguageTag } from '@SharedKernel/Domain/LanguageTag';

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
  const text = checkRoomTypeText(raw);
  if (text.isFailure()) return text;
  if (!Number.isInteger(raw.capacity) || (raw.capacity as number) < 1 || (raw.capacity as number) > 16) {
    return Result.fail(new InvalidRoomTypeCapacity(raw.capacity));
  }
  return Result.ok({ ...text.data, capacity: raw.capacity as number });
}

/** The name (trimmed, 1 to 100 characters) and the description (0 to 5,000) of a type, in its language or in a translation. */
export function checkRoomTypeText(raw: {
  name: unknown;
  description: unknown;
}): IResult<{ name: string; description: string }> {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || [...name].length > 100) return Result.fail(new InvalidRoomTypeName(raw.name));
  if (typeof raw.description !== 'string' || [...raw.description].length > 5000) {
    return Result.fail(
      new InvalidRoomTypeDescription(typeof raw.description === 'string' ? raw.description.length : 0),
    );
  }
  return Result.ok({ name, description: raw.description });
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

/**
 * The language the type's name and description are written in, which each of its units takes as its listing's language: a tag of two or
 * three letters, optionally a dash and a two-letter region, kept with the language in lower case and the region in capitals (`fr`,
 * `en-GB`). Left out, null: Listings writes the units in the language of the account that adds them.
 */
export function checkRoomTypeLanguage(raw: unknown): IResult<string | null> {
  if (raw === undefined || raw === null) return Result.ok(null);
  return checkTranslationLanguage(raw);
}

/** The language of a translation, which is always given: a tag, as `checkRoomTypeLanguage` keeps it. */
export function checkTranslationLanguage(raw: unknown): IResult<string> {
  const tag = normaliseLanguageTag(typeof raw === 'string' ? raw.trim() : raw);
  return tag === null ? Result.fail(new InvalidRoomTypeLanguage(raw)) : Result.ok(tag);
}
