import { CommandEvent } from '@Architecture/Domain';

export interface AttachAgendaEntryPayload {
  entryId: string;
  tripId: string;
}

/** The owner attaches an entry of their agenda to a trip they belong to: it becomes a visit of the trip (ADR 192). */
export class AttachAgendaEntryCommandEvent extends CommandEvent<AttachAgendaEntryPayload> {}
