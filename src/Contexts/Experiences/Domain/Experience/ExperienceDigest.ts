import { createHash } from 'node:crypto';

import { ExperienceSnapshot } from './DTOs';
import { ExperienceView } from './ReadModels';

/**
 * What binds an approval to an experience (ADR 100): the experience itself, as it would be published — what it says in its own
 * language, its categories, the languages it is translated into, its place, its access, its price, its opening hours, its best times
 * and its photos in their order — with its status and whether moderation suspended it. A change between the approval and the
 * operation is another digest, and the approval is void. The texts of its translations are not in it: the languages are.
 */
export interface ExperienceBindingContent {
  id: string;
  status: string;
  suspended: boolean;
  defaultLanguage: string | null;
  title: string | null;
  description: string | null;
  categories: string[];
  translations: string[];
  place: {
    latitude: number;
    longitude: number;
    address: string;
    city: string;
    country: string;
    timeZone: string;
  } | null;
  access: { mode: string; bookingUrl: string | null } | null;
  price: { free: boolean; perAdult: number | null; perChild: number | null; currency: string | null } | null;
  openingHours: unknown;
  bestTimes: unknown;
  photoIds: string[];
}

/** A value written with its keys in order, at every depth: the same value is the same text, whatever order it was stored in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, each]) => each !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, each]) => `${JSON.stringify(key)}:${canonical(each)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The digest of an experience: a SHA-256, in hex, of its binding content written canonically. */
export function digestOfExperience(content: ExperienceBindingContent): string {
  return createHash('sha256').update(canonical(content), 'utf8').digest('hex');
}

type Price = { free: boolean; perAdult?: number | null; perChild?: number | null; currency?: string | null } | null;
const priceOf = (price: Price): ExperienceBindingContent['price'] =>
  price === null
    ? null
    : price.free
      ? { free: true, perAdult: null, perChild: null, currency: null }
      : {
          free: false,
          perAdult: price.perAdult ?? null,
          perChild: price.perChild ?? null,
          currency: price.currency ?? null,
        };

/** The binding content of an experience as it is kept: what the handler that uses an approval digests. */
export function bindingOfSnapshot(s: ExperienceSnapshot): ExperienceBindingContent {
  return {
    id: s.id,
    status: s.status,
    suspended: s.suspendedAt !== null,
    defaultLanguage: s.description?.defaultLanguage ?? null,
    title: s.description?.title ?? null,
    description: s.description?.description ?? null,
    categories: [...(s.description?.categories ?? [])],
    translations: s.translations.map(each => each.language),
    place: s.place ? { ...s.place } : null,
    access: s.access ? { mode: s.access.mode, bookingUrl: s.access.bookingUrl } : null,
    price: priceOf(s.price),
    openingHours: s.openingHours,
    bestTimes: s.bestTimes,
    photoIds: s.photos.map(photo => photo.id),
  };
}

/**
 * The binding content of an experience as it is read in its own language (its default one): what its read answers as `digest`, the
 * same as the snapshot's.
 */
export function bindingOfView(view: ExperienceView): ExperienceBindingContent {
  return {
    id: view.id,
    status: view.status,
    suspended: view.suspendedAt !== null,
    defaultLanguage: view.defaultLanguage,
    title: view.title,
    description: view.description,
    categories: [...view.categories],
    translations: [...view.translations],
    place: view.location ? { ...view.location } : null,
    access: view.access ? { mode: view.access.mode, bookingUrl: view.access.bookingUrl } : null,
    price: priceOf(view.price),
    openingHours: view.openingHours,
    bestTimes: view.bestTimes,
    photoIds: view.photos.map(photo => photo.id),
  };
}
