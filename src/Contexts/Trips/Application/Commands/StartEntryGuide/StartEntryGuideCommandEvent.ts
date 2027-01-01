import { CommandEvent } from '@Architecture/Domain';

export interface StartEntryGuidePayload {
  entryId: string;
  /** The step to start at; none for the first. */
  stepId?: string | null;
}

/** The owner of an agenda starts the guide of one of its entries. */
export class StartEntryGuideCommandEvent extends CommandEvent<StartEntryGuidePayload> {}
