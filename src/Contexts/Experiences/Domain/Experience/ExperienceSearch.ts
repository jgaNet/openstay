import { IResult, Result, ValueObject } from '@Architecture/Domain';
import { CURRENCY_CODES, CurrencyCode } from '@SharedKernel/Domain/Money';

import { CATEGORIES, Category } from './DTOs';
import { UnknownCurrency } from './ExperienceExceptions';
import {
  InvalidCursor,
  InvalidLimit,
  InvalidRadius,
  InvalidSearchCategory,
  InvalidSearchDates,
  InvalidSearchPoint,
  InvalidSearchPrice,
  SearchDatesTooFarApart,
} from './ExperienceSearchExceptions';
import { isCalendarDay } from './OpeningHoursRules';

/** A box of the map, in degrees: its southern and northern latitudes and its western and eastern longitudes, its edges inside it. */
export interface SearchBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** Where a page of a search starts: after the experience of this id at this distance, in the search's order. */
export interface SearchPosition {
  distanceKm: number;
  id: string;
}

/** The days a search is on, `YYYY-MM-DD`, both included: local days of each experience's place. */
export interface SearchDates {
  from: string;
  to: string;
}

/** A price ceiling: the most per adult, in the minor unit of one currency. */
export interface SearchCeiling {
  maxPrice: number;
  currency: CurrencyCode;
}

/**
 * What a search of published experiences asks: a point, a radius, a category or none, days or none, free ones only or not, a price
 * ceiling or none, where its page starts, and its size.
 */
export interface ExperienceSearchDetails {
  latitude: number;
  longitude: number;
  radiusKm: number;
  category: Category | null;
  dates: SearchDates | null;
  /** Only the free experiences. */
  free: boolean;
  /** Only the free experiences, and those priced in its currency at most its price per adult; prices are never converted. */
  ceiling: SearchCeiling | null;
  after: SearchPosition | null;
  limit: number;
}

export const RADIUS_DEFAULT_KM = 25;
export const RADIUS_MAX_KM = 100;
export const LIMIT_DEFAULT = 20;
export const LIMIT_MAX = 50;
/** The last day of a search on dates is at most this many days after its first. */
export const DATES_SPAN_MAX_DAYS = 31;
const EARTH_RADIUS_KM = 6371.0088;
/** The kilometres of one degree of a great circle, on the same Earth the distance is measured on. */
const KM_PER_DEGREE = (EARTH_RADIUS_KM * Math.PI) / 180;
/** The box is drawn a little wider than the circle, so that rounding never leaves out a place on its edge. */
const BOX_MARGIN = 1.01;

/** A number given as a number or as the text of a query string; anything else is not one. */
function numberOf(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * A search of the published experiences around a point (the experience-catalog storm): a latitude and a longitude, both given, in
 * degrees; a radius in kilometres, 25 when left out, at most 100; a category of the closed list or none; days `from` and `to`, both
 * given or neither, `to` on or after `from` and at most 31 days after it; `free=true` or nothing; a ceiling `maxPrice`, a whole number
 * from 0 in the minor unit of `currency`, a currency Akoste knows, both given or neither; a cursor a previous page
 * answered, or none for the first page; a page of 1 to 50, 20 when left out. Each wrong value is refused by its own name.
 */
export class ExperienceSearch extends ValueObject<ExperienceSearchDetails> {
  static create(raw: {
    lat?: unknown;
    lng?: unknown;
    radiusKm?: unknown;
    category?: unknown;
    from?: unknown;
    to?: unknown;
    free?: unknown;
    maxPrice?: unknown;
    currency?: unknown;
    cursor?: unknown;
    limit?: unknown;
  }): IResult<ExperienceSearch> {
    const latitude = numberOf(raw.lat);
    const longitude = numberOf(raw.lng);
    if (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      return Result.fail(new InvalidSearchPoint({ lat: raw.lat, lng: raw.lng }));
    }
    const radiusKm = raw.radiusKm === undefined ? RADIUS_DEFAULT_KM : numberOf(raw.radiusKm);
    if (radiusKm === null || radiusKm <= 0 || radiusKm > RADIUS_MAX_KM)
      return Result.fail(new InvalidRadius(raw.radiusKm));

    let category: Category | null = null;
    if (raw.category !== undefined) {
      category = CATEGORIES.find(each => each === raw.category) ?? null;
      if (category === null) return Result.fail(new InvalidSearchCategory(raw.category));
    }

    let dates: SearchDates | null = null;
    if (raw.from !== undefined || raw.to !== undefined) {
      const { from, to } = raw;
      if (!isCalendarDay(from) || !isCalendarDay(to) || to < from) {
        return Result.fail(new InvalidSearchDates({ from, to }));
      }
      const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
      if (span > DATES_SPAN_MAX_DAYS) return Result.fail(new SearchDatesTooFarApart({ from, to }));
      dates = { from, to };
    }

    if (raw.free !== undefined && raw.free !== 'true' && raw.free !== true) {
      return Result.fail(new InvalidSearchPrice({ free: raw.free }));
    }
    const free = raw.free !== undefined;

    let ceiling: SearchCeiling | null = null;
    if (raw.maxPrice !== undefined || raw.currency !== undefined) {
      const maxPrice = numberOf(raw.maxPrice);
      if (maxPrice === null || !Number.isSafeInteger(maxPrice) || maxPrice < 0 || raw.currency === undefined) {
        return Result.fail(new InvalidSearchPrice({ maxPrice: raw.maxPrice, currency: raw.currency }));
      }
      const currency = CURRENCY_CODES.find(each => each === raw.currency);
      if (!currency) return Result.fail(new UnknownCurrency(raw.currency));
      ceiling = { maxPrice, currency };
    }

    const limit = raw.limit === undefined ? LIMIT_DEFAULT : numberOf(raw.limit);
    if (limit === null || !Number.isInteger(limit) || limit < 1 || limit > LIMIT_MAX) {
      return Result.fail(new InvalidLimit(raw.limit));
    }

    const after = raw.cursor === undefined ? null : positionOf(raw.cursor);
    if (raw.cursor !== undefined && after === null) return Result.fail(new InvalidCursor(raw.cursor));

    return Result.ok(
      new ExperienceSearch({ latitude, longitude, radiusKm, category, dates, free, ceiling, after, limit }),
    );
  }

  /** The box of the map the circle of the search is inside: the place a store looks first, before the distance is measured. */
  get box(): SearchBox {
    const { latitude, longitude, radiusKm } = this.value;
    const dLat = (radiusKm * BOX_MARGIN) / KM_PER_DEGREE;
    const south = Math.max(-90, latitude - dLat);
    const north = Math.min(90, latitude + dLat);
    const cos = Math.cos((Math.max(Math.abs(south), Math.abs(north)) * Math.PI) / 180);
    const dLng = cos < 1e-6 ? 360 : (radiusKm * BOX_MARGIN) / (KM_PER_DEGREE * cos);
    const west = longitude - dLng;
    const east = longitude + dLng;
    // A box that crosses the antimeridian looks at every longitude: the distance then keeps only what is in the circle.
    if (west < -180 || east > 180) return { south, north, west: -180, east: 180 };
    return { south, north, west, east };
  }

  /** Whether the place, at `distanceKm` from the point, is in the search: inside its radius, and after the page's start. */
  takes(distanceKm: number, id: string): boolean {
    if (distanceKm > this.value.radiusKm) return false;
    const after = this.value.after;
    return after === null || distanceKm > after.distanceKm || (distanceKm === after.distanceKm && id > after.id);
  }

  protected equalsValue(a: ExperienceSearchDetails, b: ExperienceSearchDetails): boolean {
    return (
      a.latitude === b.latitude &&
      a.longitude === b.longitude &&
      a.radiusKm === b.radiusKm &&
      a.category === b.category &&
      a.dates?.from === b.dates?.from &&
      a.dates?.to === b.dates?.to &&
      a.free === b.free &&
      a.ceiling?.maxPrice === b.ceiling?.maxPrice &&
      a.ceiling?.currency === b.ceiling?.currency &&
      a.limit === b.limit &&
      a.after?.distanceKm === b.after?.distanceKm &&
      a.after?.id === b.after?.id
    );
  }
}

/** The distance between two points of the map, in kilometres, along the surface of the Earth (the haversine formula). */
export function distanceKm(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(to.latitude - from.latitude);
  const dLng = rad(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.latitude)) * Math.cos(rad(to.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The cursor of the page that starts after this experience: opaque to a client, read back by `ExperienceSearch.create`. */
export function cursorOf(position: SearchPosition): string {
  return Buffer.from(JSON.stringify([position.distanceKm, position.id]), 'utf8').toString('base64url');
}

function positionOf(raw: unknown): SearchPosition | null {
  if (typeof raw !== 'string' || raw === '') return null;
  try {
    const decoded: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!Array.isArray(decoded) || decoded.length !== 2) return null;
    const [distance, id] = decoded;
    if (typeof distance !== 'number' || !Number.isFinite(distance) || distance < 0) return null;
    if (typeof id !== 'string' || id === '') return null;
    return { distanceKm: distance, id };
  } catch {
    return null;
  }
}
