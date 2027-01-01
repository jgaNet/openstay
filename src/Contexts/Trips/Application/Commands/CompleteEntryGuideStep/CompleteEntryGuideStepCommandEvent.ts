import { CommandEvent } from '@Architecture/Domain';

export interface CompleteEntryGuideStepPayload {
  entryId: string;
  stepId: string;
}

/** The owner of an agenda finishes a step of the guide of one of its entries. */
export class CompleteEntryGuideStepCommandEvent extends CommandEvent<CompleteEntryGuideStepPayload> {}
