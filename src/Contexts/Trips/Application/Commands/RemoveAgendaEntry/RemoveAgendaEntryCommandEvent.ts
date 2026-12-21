import { CommandEvent } from '@Architecture/Domain';

export interface RemoveAgendaEntryPayload {
  entryId: string;
}

/** The owner removes an entry of their agenda (ADR 192). */
export class RemoveAgendaEntryCommandEvent extends CommandEvent<RemoveAgendaEntryPayload> {}
