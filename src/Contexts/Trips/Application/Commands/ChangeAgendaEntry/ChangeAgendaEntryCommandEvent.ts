import { CommandEvent } from '@Architecture/Domain';

import { VisitInput } from '@Contexts/Trips/Domain/Trip/DTOs';

export interface ChangeAgendaEntryPayload {
  entryId: string;
  changes: Partial<VisitInput>;
}

/** The owner changes an entry of their agenda (ADR 192). */
export class ChangeAgendaEntryCommandEvent extends CommandEvent<ChangeAgendaEntryPayload> {}
