import { AccessMode, Category, ExperienceStatus } from './DTOs';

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
  draftedAt: string;
  publishedAt: string | null;
}

/** A published experience as a search finds it: what it is, where, how it is attended, and how far it is from the point searched. */
export interface ExperienceCardView {
  id: string;
  /** Its title, in its default language. */
  title: string;
  categories: Category[];
  city: string;
  country: string;
  accessMode: AccessMode;
  /** The distance from the point searched, in kilometres, to the nearest ten metres. */
  distanceKm: number;
}

/** A page of a search: its experiences in the search's order, and the cursor of the next page, or null when there is none. */
export interface ExperienceSearchPage {
  experiences: ExperienceCardView[];
  nextCursor: string | null;
}
