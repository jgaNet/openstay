import { CommandEvent } from '@Architecture/Domain';

export interface ResetEntryGuideProgressPayload {
  entryId: string;
}

/** The owner of an agenda starts the guide of one of its entries over. */
export class ResetEntryGuideProgressCommandEvent extends CommandEvent<ResetEntryGuideProgressPayload> {}
