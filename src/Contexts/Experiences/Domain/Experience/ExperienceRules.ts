import { IResult, Result } from '@Architecture/Domain';
import { normaliseLanguageTag } from '@SharedKernel/Domain/LanguageTag';
import { CURRENCY_CODES } from '@SharedKernel/Domain/Money';

import {
  ACCESS_MODES,
  CATEGORIES,
  Category,
  ExperienceAccess,
  ExperienceDescription,
  ExperiencePlace,
  ExperiencePrice,
  ExperienceTranslation,
} from './DTOs';
import {
  InvalidPrice,
  UnknownCurrency,
  BookingAddressMissing,
  InvalidAddress,
  InvalidBookingAddress,
  InvalidCategories,
  InvalidCity,
  InvalidCountry,
  InvalidDescription,
  InvalidLanguage,
  InvalidLocation,
  InvalidTimeZone,
  InvalidTitle,
  UnknownAccessMode,
} from './ExperienceExceptions';

export const TITLE_MAX_LENGTH = 100;
export const DESCRIPTION_MAX_LENGTH = 5000;
export const ADDRESS_MAX_LENGTH = 500;
export const CITY_MAX_LENGTH = 100;
export const BOOKING_URL_MAX_LENGTH = 2000;
export const CATEGORIES_MAX = 3;

/**
 * The countries an experience may be in, by their ISO 3166-1 alpha-2 code, in capitals: the countries a listing may be in, copied from
 * Listings' rule (contexts stay apart), so that an experience is found where a stay is.
 */
export const COUNTRY_CODES = [
  'AT',
  'BE',
  'CH',
  'DE',
  'ES',
  'FR',
  'GB',
  'IE',
  'IT',
  'JP',
  'LU',
  'NL',
  'PT',
  'US',
] as const;

const trimmedWithin = (raw: unknown, max: number): string | null => {
  const text = typeof raw === 'string' ? raw.trim() : '';
  return text && [...text].length <= max ? text : null;
};

/** The language, the title, the description and the categories, each checked; trimmed where a blank is a refusal. */
export function checkDescription(raw: {
  defaultLanguage: unknown;
  title: unknown;
  description: unknown;
  categories: unknown;
}): IResult<ExperienceDescription> {
  const language = normaliseLanguageTag(typeof raw.defaultLanguage === 'string' ? raw.defaultLanguage.trim() : null);
  if (language === null) return Result.fail(new InvalidLanguage(raw.defaultLanguage));
  const title = trimmedWithin(raw.title, TITLE_MAX_LENGTH);
  if (title === null) return Result.fail(new InvalidTitle(raw.title));
  const description = trimmedWithin(raw.description, DESCRIPTION_MAX_LENGTH);
  if (description === null) {
    return Result.fail(new InvalidDescription(typeof raw.description === 'string' ? [...raw.description].length : 0));
  }
  const categories = checkCategories(raw.categories);
  if (categories.isFailure()) return Result.fail(categories.error);
  return Result.ok({ defaultLanguage: language, title, description, categories: categories.data });
}

/** One to three distinct categories, each of the closed list; anything else is refused by one name. */
export function checkCategories(raw: unknown): IResult<Category[]> {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > CATEGORIES_MAX) {
    return Result.fail(new InvalidCategories(raw));
  }
  const known = raw.filter((each): each is Category => CATEGORIES.includes(each as Category));
  if (known.length !== raw.length || new Set(known).size !== known.length) {
    return Result.fail(new InvalidCategories(raw));
  }
  return Result.ok(known);
}

/** Whether the runtime knows a zone of the tz database by this name, as written (`Europe/Paris`), as a listing's zone is checked. */
function isKnownZone(name: string): boolean {
  if (!/^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)+$/.test(name) && name !== 'UTC') return false;
  try {
    return new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone === name;
  } catch {
    return false;
  }
}

function isDegree(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}

/** The point, the address, the city, the country and the time zone, each checked; trimmed where a blank is a refusal. */
export function checkPlace(raw: {
  latitude: unknown;
  longitude: unknown;
  address: unknown;
  city: unknown;
  country: unknown;
  timeZone: unknown;
}): IResult<ExperiencePlace> {
  if (!isDegree(raw.latitude, 90) || !isDegree(raw.longitude, 180)) {
    return Result.fail(new InvalidLocation({ latitude: raw.latitude, longitude: raw.longitude }));
  }
  const address = trimmedWithin(raw.address, ADDRESS_MAX_LENGTH);
  if (address === null) return Result.fail(new InvalidAddress(raw.address));
  const city = trimmedWithin(raw.city, CITY_MAX_LENGTH);
  if (city === null) return Result.fail(new InvalidCity(raw.city));
  const country = COUNTRY_CODES.find(each => each === raw.country);
  if (!country) return Result.fail(new InvalidCountry(raw.country));
  if (typeof raw.timeZone !== 'string' || !isKnownZone(raw.timeZone)) {
    return Result.fail(new InvalidTimeZone(raw.timeZone));
  }
  return Result.ok({
    latitude: raw.latitude,
    longitude: raw.longitude,
    address,
    city,
    country,
    timeZone: raw.timeZone,
  });
}

/**
 * The access mode (the experience-catalog storm): `free`, with no address (one given is not kept), or `external`, with the https
 * address where the organiser takes bookings; any other mode is refused by name, and so is an external one with no address or with
 * an address that is not https.
 */
export function checkAccess(raw: { mode: unknown; bookingUrl?: unknown }): IResult<ExperienceAccess> {
  const mode = ACCESS_MODES.find(each => each === raw.mode);
  if (!mode) return Result.fail(new UnknownAccessMode(raw.mode));
  if (mode === 'free') return Result.ok({ mode, bookingUrl: null });

  const given = typeof raw.bookingUrl === 'string' ? raw.bookingUrl.trim() : raw.bookingUrl;
  if (given === undefined || given === null || given === '') return Result.fail(new BookingAddressMissing());
  if (typeof given !== 'string' || given.length > BOOKING_URL_MAX_LENGTH || !isHttps(given)) {
    return Result.fail(new InvalidBookingAddress(raw.bookingUrl));
  }
  return Result.ok({ mode, bookingUrl: given });
}

function isHttps(text: string): boolean {
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.hostname.length > 0 && !url.username && !url.password;
  } catch {
    return false;
  }
}

/**
 * A translation (the experience-catalog storm, as a listing's): a language tag, a title and a description, each checked by the rule
 * describing follows; trimmed where a blank is a refusal. Whether the language is the experience's default is the experience's to say.
 */
export function checkTranslation(raw: {
  language: unknown;
  title: unknown;
  description: unknown;
}): IResult<ExperienceTranslation> {
  const language = normaliseLanguageTag(typeof raw.language === 'string' ? raw.language.trim() : null);
  if (language === null) return Result.fail(new InvalidLanguage(raw.language));
  const title = trimmedWithin(raw.title, TITLE_MAX_LENGTH);
  if (title === null) return Result.fail(new InvalidTitle(raw.title));
  const description = trimmedWithin(raw.description, DESCRIPTION_MAX_LENGTH);
  if (description === null) {
    return Result.fail(new InvalidDescription(typeof raw.description === 'string' ? [...raw.description].length : 0));
  }
  return Result.ok({ language, title, description });
}

/** The most an indicative price says per person, in the minor unit of its currency: a million euros, pounds or francs. */
export const PRICE_MAX = 100_000_000;

const isWhole = (value: unknown, min: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= PRICE_MAX;

/**
 * An indicative price (the experience-catalog storm): free, with no amount (amounts given are not kept); or a price per adult above 0,
 * a price per child from 0 or none, whole numbers of at most 100,000,000 in the minor unit of a currency Akoste knows (`UnknownCurrency`); every other value
 * is refused as `InvalidPrice`.
 */
export function checkPrice(raw: {
  free: unknown;
  perAdult?: unknown;
  perChild?: unknown;
  currency?: unknown;
}): IResult<ExperiencePrice> {
  if (raw.free === true) return Result.ok({ free: true });
  if (raw.free !== false) return Result.fail(new InvalidPrice('free is true or false', raw.free));
  if (!isWhole(raw.perAdult, 1)) return Result.fail(new InvalidPrice('perAdult', raw.perAdult));
  const perChild = raw.perChild ?? null;
  if (perChild !== null && !isWhole(perChild, 0)) return Result.fail(new InvalidPrice('perChild', raw.perChild));
  const currency = CURRENCY_CODES.find(each => each === raw.currency);
  if (!currency) return Result.fail(new UnknownCurrency(raw.currency));
  return Result.ok({ free: false, perAdult: raw.perAdult, perChild, currency });
}
