import { OccurrenceView } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ReadModels';

import { AccessMode, BestTime, Category, ExperiencePrice, ExperienceStatus, OpeningHours } from './DTOs';
import { ChecklistStep } from './ExperienceChecklist';
import { ExperiencePhoto } from './ExperiencePhoto';

/**
 * An indicative price as a reader reads it (the experience-catalog storm): free, or per adult and per child (null when none was given)
 * in the minor unit of its currency; always `indicative: true`, since it is paid at the organiser's, never on Akoste.
 */
export type ExperiencePriceView =
  | { free: true; indicative: true }
  | { free: false; perAdult: number; perChild: number | null; currency: string; indicative: true };

/** A price as a reader reads it, from the price the experience keeps. */
export const priceViewOf = (price: ExperiencePrice): ExperiencePriceView =>
  price.free
    ? { free: true, indicative: true }
    : { free: false, perAdult: price.perAdult, perChild: price.perChild, currency: price.currency, indicative: true };

/** A photo as a reader reads it: what it is and where it is read, never its key, its source nor its bytes. */
export type ExperiencePhotoView = Pick<ExperiencePhoto, 'id' | 'url' | 'type' | 'size' | 'addedAt'>;

/** A photo as a reader reads it, from the photo the experience keeps. */
export const photoViewOf = ({ id, url, type, size, addedAt }: ExperiencePhoto): ExperiencePhotoView => ({
  id,
  url,
  type,
  size,
  addedAt,
});

/** An experience as it is read: its organiser, its status and what it says of itself, each step null until it is done. */
export interface ExperienceView {
  id: string;
  accountId: string;
  organisationId: string | null;
  status: ExperienceStatus;
  /** The language its own title and description are written in; null until it is described. */
  defaultLanguage: string | null;
  /**
   * The language `title` and `description` are in: the best match for the reader's `Accept-Language` among its default language and
   * its translations, else its default language; null until it is described.
   */
  language: string | null;
  /** Its title in `language`. */
  title: string | null;
  /** Its description in `language`. */
  description: string | null;
  /** The languages it is translated into, other than its default one, in the order of their tags. */
  translations: string[];
  categories: Category[];
  /** Where it takes place; null until it is placed. */
  location: {
    latitude: number;
    longitude: number;
    address: string;
    city: string;
    country: string;
    timeZone: string;
  } | null;
  /** How a person attends it; null until it is set. */
  access: { mode: AccessMode; bookingUrl: string | null } | null;
  /** When a permanent experience is open, each day of the week and the dates it is closed; null when it has none. */
  openingHours: OpeningHours | null;
  /** The best times to visit, with the crowd its organiser expects; none when it said none. */
  bestTimes: BestTime[];
  /** Its photos, in its organiser's order, the first the cover; none until one is added. */
  photos: ExperiencePhotoView[];
  /** Its indicative price; null until it is priced. */
  price: ExperiencePriceView | null;
  draftedAt: string;
  publishedAt: string | null;
  unpublishedAt: string | null;
  archivedAt: string | null;
  /** When moderation suspended it, apart from its status; null while it is not suspended. */
  suspendedAt: string | null;
}

/** How many of an experience's next occurrences its page shows; the rest are read on its occurrences. */
export const NEXT_OCCURRENCES_SHOWN = 5;

/**
 * An experience as its page reads it: what it is, its next scheduled occurrences not over yet, the first first (at most five), and
 * its digest — what an approval of an operation on it (publishing, archiving, reinstating) binds to, the experience as it is.
 */
export interface ExperiencePageView extends ExperienceView {
  nextOccurrences: OccurrenceView[];
  digest: string;
}

/**
 * How a found experience says when it takes place: dated occurrences, weekly opening hours, or neither — found on every date then
 * (the experience-catalog storm). An experience with both says occurrences.
 */
export type ScheduleKind = 'occurrences' | 'opening-hours' | 'none';

/** A published experience as a search finds it: what it is, where, how it is attended, and how far it is from the point searched. */
export interface ExperienceCardView {
  id: string;
  /** Its title, in `language`. */
  title: string;
  /** The language its title is in: the best match for the reader's `Accept-Language`, else its default language. */
  language: string;
  categories: Category[];
  city: string;
  country: string;
  accessMode: AccessMode;
  /** Its indicative price, or null for an experience published before prices were asked. */
  price: ExperiencePriceView | null;
  schedule: ScheduleKind;
  /** Its cover, the first of its photos, or null when it has none: a card shows one photo, its page shows them all. */
  cover: ExperiencePhotoView | null;
  /** The distance from the point searched, in kilometres, to the nearest ten metres. */
  distanceKm: number;
}

/** A page of a search: its experiences in the search's order, and the cursor of the next page, or null when there is none. */
export interface ExperienceSearchPage {
  experiences: ExperienceCardView[];
  nextCursor: string | null;
}

/** A step of an experience's checklist as its organiser side reads it: whether it is done, and whether publishing requires it. */
export interface ExperienceChecklistStepView {
  key: ChecklistStep;
  done: boolean;
  required: boolean;
}

/** A refusal publishing would answer now: the name of its rule, and what it says. */
export interface ExperiencePublishBlockerView {
  code: string;
  message: string;
}

/**
 * An experience's checklist (the experience-catalog storm), for its organiser side: each step in order, done or not, required or
 * recommended; how many are done; and what publishing refuses while required steps are not done, in the order it refuses them.
 */
export interface ExperienceChecklistView {
  experienceId: string;
  status: ExperienceStatus;
  progress: { done: number; total: number };
  steps: ExperienceChecklistStepView[];
  publishBlockers: ExperiencePublishBlockerView[];
}
