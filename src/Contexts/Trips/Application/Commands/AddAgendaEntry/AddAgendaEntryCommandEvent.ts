import { CommandEvent } from '@Architecture/Domain';

import { AgendaEntryInput } from '@Contexts/Trips/Domain/Agenda/DTOs';

export interface AddAgendaEntryPayload {
  entry: AgendaEntryInput;
}

/** A signed-in account, or the assistant on their word, keeps something to do in their own agenda (ADR 193). */
export class AddAgendaEntryCommandEvent extends CommandEvent<AddAgendaEntryPayload> {}
