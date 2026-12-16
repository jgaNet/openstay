/** Where an experience is in its life, in this slice: a draft its organiser prepares, or published, read and found by anyone. */
export type ExperienceStatus = 'draft' | 'published';

export const EXPERIENCE_STATUSES: readonly ExperienceStatus[] = ['draft', 'published'];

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
  draftedAt: string;
  publishedAt: string | null;
}
