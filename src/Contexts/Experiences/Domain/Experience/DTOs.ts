import { CurrencyCode } from '@SharedKernel/Domain/Money';

import { ExperiencePhoto } from './ExperiencePhoto';

/**
 * Where an experience is in its life (the experience-catalog storm): a draft its organiser prepares; published, read and found by
 * anyone; unpublished, back with its organiser side until it is published again; or archived, for good, changed by nobody.
 */
export type ExperienceStatus = 'draft' | 'published' | 'unpublished' | 'archived';

export const EXPERIENCE_STATUSES: readonly ExperienceStatus[] = ['draft', 'published', 'unpublished', 'archived'];

/** The closed list of an experience's categories (the experience-catalog storm). */
export const CATEGORIES = [
  'nature',
  'culture',
  'heritage',
  'gastronomy',
  'sport',
  'relaxation',
  'family',
  'nightlife',
  'workshops',
  'shows-and-concerts',
] as const;

export type Category = (typeof CATEGORIES)[number];

/** How a person attends an experience: free, with no booking, or booked at its organiser's own address. */
export type AccessMode = 'free' | 'external';

export const ACCESS_MODES: readonly AccessMode[] = ['free', 'external'];

/** What an experience says of itself, each value checked by its rule. */
export interface ExperienceDescription {
  /** The language its title and description are written in, a tag (`fr`, `en-GB`). */
  defaultLanguage: string;
  title: string;
  description: string;
  /** One to three distinct categories of the closed list, in the order given. */
  categories: Category[];
}

/** Where an experience takes place: a point of the map, its address, its city, its country and the time zone of the place. */
export interface ExperiencePlace {
  latitude: number;
  longitude: number;
  address: string;
  city: string;
  country: string;
  timeZone: string;
}

/** How a person attends an experience: free (no address), or external, with the https address where it is booked. */
export interface ExperienceAccess {
  mode: AccessMode;
  bookingUrl: string | null;
}

/** The days of the week, Monday first, as opening hours name them. */
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export type Weekday = (typeof WEEKDAYS)[number];

/** A range of the hours of a day, read on a clock of the place: `from` before `to`, both `HH:MM`, `to` up to `24:00`. */
export interface TimeRange {
  from: string;
  to: string;
}

/**
 * When a permanent experience is open (the experience-catalog storm): for each day of the week, its ranges in the order of the day,
 * none on a day it is closed; and the dates it is closed all the same (`YYYY-MM-DD`, in the order of the calendar).
 */
export interface OpeningHours {
  week: Record<Weekday, TimeRange[]>;
  closedDates: string[];
}

/** The crowd an organiser expects at a time of the day, as they know it. */
export const CROWD_LEVELS = ['quiet', 'moderate', 'busy'] as const;

export type CrowdLevel = (typeof CROWD_LEVELS)[number];

/**
 * A best time to visit (the experience-catalog storm): the months it holds for (1 to 12, in their order; null for the whole year), a
 * range of the hours of the day, and the crowd the organiser expects then. Shown with the experience, never a reason to hide it.
 */
export interface BestTime {
  months: number[] | null;
  from: string;
  to: string;
  crowd: CrowdLevel;
}

/** What an experience says in a language other than its default one: its title and its description, each checked as describing does. */
export interface ExperienceTranslation {
  /** A language tag (`en`, `de-CH`), never the experience's default language. */
  language: string;
  title: string;
  description: string;
}

/**
 * The indicative price of an experience (the experience-catalog storm): free, or a price per adult and optionally per child, in the
 * minor unit of a currency Akoste knows. Shown as indicative and paid at the organiser's, never on Akoste.
 */
export type ExperiencePrice =
  { free: true } | { free: false; perAdult: number; perChild: number | null; currency: CurrencyCode };

/** An experience as it is kept, with the version it was read at. */
export interface ExperienceSnapshot {
  id: string;
  version: number;
  /** The account that drafted it. */
  accountId: string;
  /** The organisation it was drafted for, or null when it is its account's own. */
  organisationId: string | null;
  status: ExperienceStatus;
  /** Null until it is described. */
  description: ExperienceDescription | null;
  /** Null until it is placed. */
  place: ExperiencePlace | null;
  /** Null until its access mode is set. */
  access: ExperienceAccess | null;
  /** Null until opening hours are set, and once they are cleared. */
  openingHours: OpeningHours | null;
  /** The best times to visit, in the order given; none until they are set. */
  bestTimes: BestTime[];
  /** Its photos, in the organiser's order, the first the cover; none until one is added. */
  photos: ExperiencePhoto[];
  /** Its title and description in other languages than its default, one each, in the order of their tags. */
  translations: ExperienceTranslation[];
  /** Null until it is priced. */
  price: ExperiencePrice | null;
  draftedAt: string;
  /** When it was last published; kept when it is unpublished. */
  publishedAt: string | null;
  /** When it was last unpublished; null when it never was. */
  unpublishedAt: string | null;
  /** When it was archived; null until it is. */
  archivedAt: string | null;
  /**
   * When moderation suspended it, upholding a report of it, apart from its organiser's own status; null while it is not suspended,
   * and again once an administrator reinstates it.
   */
  suspendedAt: string | null;
}
