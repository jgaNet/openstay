import { CommandEvent } from '@Architecture/Domain';

import { VisitGuideInput } from '@Contexts/Trips/Domain/VisitGuide/DTOs';

export interface SaveEntryGuidePayload {
  entryId: string;
  guide: VisitGuideInput;
  /** The version the writer read (0: none yet); none to save whatever is there. */
  expectedVersion?: number | null;
}

/** The owner of an agenda writes the guide of one of its entries, all of it at once (ADR 243). */
export class SaveEntryGuideCommandEvent extends CommandEvent<SaveEntryGuidePayload> {}
