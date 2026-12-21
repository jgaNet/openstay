import { EntrySource, TripVisit, VisitInput } from '@Contexts/Trips/Domain/Trip/DTOs';

/** How much an agenda holds (ADR 193). */
export const AGENDA_LIMITS = { entries: 500 } as const;

/**
 * Something to do kept in a person's agenda (ADR 193): what a visit is, so that it moves into a trip and back unchanged, where it was
 * found, and when it was kept.
 */
export interface AgendaEntry extends Omit<TripVisit, 'addedBy'> {
  source: EntrySource | null;
  addedAt: string;
}

/** An agenda as it is kept, with the version it was read at: its owner, the secret of its calendar link and its entries, by day. */
export interface AgendaSnapshot {
  id: string;
  version: number;
  ownerId: string;
  calendarSecret: string;
  entries: AgendaEntry[];
  createdAt: string;
}

/** Where an entry was found, as a caller gives it. */
export interface EntrySourceInput {
  provider: string;
  externalId?: string | null;
}

/** An entry as a caller gives it: a visit, and where it was found. */
export interface AgendaEntryInput extends VisitInput {
  source?: EntrySourceInput | null;
}
