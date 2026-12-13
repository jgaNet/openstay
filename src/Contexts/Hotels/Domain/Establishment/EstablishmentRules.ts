import { IResult, Result } from '@Architecture/Domain';
import { Currency } from '@SharedKernel/Domain';
import { normaliseLanguageTag } from '@SharedKernel/Domain/LanguageTag';

import { ReceptionHours } from './DTOs';
import {
  InvalidEstablishmentAddress,
  InvalidEstablishmentCity,
  InvalidEstablishmentCountry,
  InvalidEstablishmentDescription,
  InvalidEstablishmentLanguage,
  InvalidEstablishmentName,
  InvalidReceptionHours,
} from './EstablishmentExceptions';

const trimmedWithin = (raw: unknown, max: number): string | null => {
  const text = typeof raw === 'string' ? raw.trim() : '';
  return text && [...text].length <= max ? text : null;
};

/** What a host says about an establishment, as it is kept: every value checked by its rule. */
export interface EstablishmentDetails {
  name: string;
  description: string;
  address: string;
  receptionHours: ReceptionHours | null;
}

/** Where an establishment is and what it is priced in, said once when it is opened: its units are listings there, in that currency. */
export interface EstablishmentPlace {
  city: string;
  country: string;
  currency: string;
}

/** The name, the description, the address and the reception hours (or none), each checked; trimmed where a blank is a refusal. */
export function checkDetails(raw: {
  name: unknown;
  description: unknown;
  address: unknown;
  receptionHours: unknown;
}): IResult<EstablishmentDetails> {
  const name = trimmedWithin(raw.name, 100);
  if (name === null) return Result.fail(new InvalidEstablishmentName(raw.name));
  const description = checkEstablishmentDescription(raw.description);
  if (description.isFailure()) return Result.fail(description.error);
  const address = trimmedWithin(raw.address, 500);
  if (address === null) return Result.fail(new InvalidEstablishmentAddress(raw.address));
  const hours = checkReceptionHours(raw.receptionHours);
  if (hours.isFailure()) return Result.fail(hours.error);
  return Result.ok({ name, description: description.data, address, receptionHours: hours.data });
}

/** The city (trimmed), the country (two capitals) and the currency (one Port Ouvert prices in). */
export function checkPlace(raw: { city: unknown; country: unknown; currency: unknown }): IResult<EstablishmentPlace> {
  const city = trimmedWithin(raw.city, 100);
  if (city === null) return Result.fail(new InvalidEstablishmentCity(raw.city));
  if (typeof raw.country !== 'string' || !/^[A-Z]{2}$/.test(raw.country)) {
    return Result.fail(new InvalidEstablishmentCountry(raw.country));
  }
  const currency = Currency.create(raw.currency);
  if (currency.isFailure()) return Result.fail(currency.error);
  return Result.ok({ city, country: raw.country, currency: currency.data.code });
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** No hours (`null` or left out), or an opening and a closing time, HH:MM, the opening first. */
function checkReceptionHours(raw: unknown): IResult<ReceptionHours | null> {
  if (raw === null || raw === undefined) return Result.ok(null);
  const { from, to } = raw as { from?: unknown; to?: unknown };
  if (typeof from !== 'string' || typeof to !== 'string' || !TIME.test(from) || !TIME.test(to) || from >= to) {
    return Result.fail(new InvalidReceptionHours(raw));
  }
  return Result.ok({ from, to });
}

/** An establishment's description, 0 to 5,000 characters, in its language or in a translation. */
export function checkEstablishmentDescription(raw: unknown): IResult<string> {
  if (typeof raw !== 'string' || [...raw].length > 5000) {
    return Result.fail(new InvalidEstablishmentDescription(typeof raw === 'string' ? raw.length : 0));
  }
  return Result.ok(raw);
}

/**
 * The language an establishment's description is written in (ADR 126): a tag (`fr`, `en-GB`), kept with the language in lower case
 * and the region in capitals. Left out, null: its description has no known language.
 */
export function checkEstablishmentLanguage(raw: unknown): IResult<string | null> {
  if (raw === undefined || raw === null) return Result.ok(null);
  return checkEstablishmentTranslationLanguage(raw);
}

/** The language of a translation of an establishment's description, which is always given: a tag. */
export function checkEstablishmentTranslationLanguage(raw: unknown): IResult<string> {
  const tag = normaliseLanguageTag(typeof raw === 'string' ? raw.trim() : raw);
  return tag === null ? Result.fail(new InvalidEstablishmentLanguage(raw)) : Result.ok(tag);
}
