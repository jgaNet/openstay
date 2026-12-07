/** Where an establishment is in its life: a draft its organisation prepares, or published, read and searched by anyone. */
export type EstablishmentStatus = 'draft' | 'published';

export const ESTABLISHMENT_STATUSES: readonly EstablishmentStatus[] = ['draft', 'published'];

/** The hours the reception is open, each HH:MM. */
export interface ReceptionHours {
  from: string;
  to: string;
}

/** An establishment as it is kept, with the version it was read at. */
export interface EstablishmentSnapshot {
  id: string;
  version: number;
  organisationId: string;
  /** The owner of the organisation when the establishment was opened: the host of every unit listing it makes. */
  hostId: string;
  name: string;
  description: string;
  address: string;
  receptionHours: ReceptionHours | null;
  city: string;
  country: string;
  currency: string;
  status: EstablishmentStatus;
  openedAt: string;
  publishedAt: string | null;
  /** Where it is on the map, in degrees; null until it is placed. */
  location: { latitude: number; longitude: number } | null;
  /** The language its description is written in, a tag; null when none was given (ADR 126). */
  language: string | null;
  /** Its description in the languages other than its own, in the order they were first written (ADR 126). */
  translations: { language: string; description: string }[];
}
