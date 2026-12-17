/** Where an occurrence is in its life: scheduled, or cancelled — kept, marked so, and no longer found by a search on its dates. */
export type OccurrenceStatus = 'scheduled' | 'cancelled';

export const OCCURRENCE_STATUSES: readonly OccurrenceStatus[] = ['scheduled', 'cancelled'];

/** An occurrence of an experience as it is kept, with the version it was read at. */
export interface ExperienceOccurrenceSnapshot {
  id: string;
  version: number;
  experienceId: string;
  /** The experience's organiser when it was scheduled: the account that drafted it, and its organisation or none. */
  accountId: string;
  organisationId: string | null;
  /** The time zone of the experience's place its local times are read in. */
  timeZone: string;
  /** Its start and its end as a clock of the place reads them, `YYYY-MM-DDTHH:MM`. */
  start: string;
  end: string;
  /** The same two moments, as instants in UTC (ISO 8601). */
  startsAt: string;
  endsAt: string;
  /** The capacity its organiser declares, or null when they declare none. */
  capacity: number | null;
  status: OccurrenceStatus;
  scheduledAt: string;
  cancelledAt: string | null;
}
