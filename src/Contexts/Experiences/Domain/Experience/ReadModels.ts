import { OccurrenceView } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ReadModels';

import { AccessMode, BestTime, Category, ExperienceStatus, OpeningHours } from './DTOs';
import { ExperiencePhoto } from './ExperiencePhoto';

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
  /** The language its title and description are written in; null until it is described. */
  defaultLanguage: string | null;
  title: string | null;
  description: string | null;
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
  draftedAt: string;
  publishedAt: string | null;
}

/** How many of an experience's next occurrences its page shows; the rest are read on its occurrences. */
export const NEXT_OCCURRENCES_SHOWN = 5;

/** An experience as its page reads it: what it is, and its next scheduled occurrences not over yet, the first first (at most five). */
export interface ExperiencePageView extends ExperienceView {
  nextOccurrences: OccurrenceView[];
}

/**
 * How a found experience says when it takes place: dated occurrences, weekly opening hours, or neither — found on every date then
 * (the experience-catalog storm). An experience with both says occurrences.
 */
export type ScheduleKind = 'occurrences' | 'opening-hours' | 'none';

/** A published experience as a search finds it: what it is, where, how it is attended, and how far it is from the point searched. */
export interface ExperienceCardView {
  id: string;
  /** Its title, in its default language. */
  title: string;
  categories: Category[];
  city: string;
  country: string;
  accessMode: AccessMode;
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
