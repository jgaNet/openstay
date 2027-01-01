import { CommandEvent } from '@Architecture/Domain';

export interface RemoveEntryGuidePayload {
  entryId: string;
}

/** The owner of an agenda removes the guide of one of its entries (ADR 243). */
export class RemoveEntryGuideCommandEvent extends CommandEvent<RemoveEntryGuidePayload> {}
