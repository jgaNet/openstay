import { CommandEvent } from '@Architecture/Domain';

import { VisitGuideInput } from '@Contexts/Trips/Domain/VisitGuide/DTOs';

export interface SaveVisitGuidePayload {
  tripId: string;
  visitId: string;
  guide: VisitGuideInput;
  /** The version the writer read (0: none yet); none to save whatever is there. */
  expectedVersion?: number | null;
}

/** A member writes the guide of a visit, all of it at once. */
export class SaveVisitGuideCommandEvent extends CommandEvent<SaveVisitGuidePayload> {}
