import { IResult } from '@Architecture/Domain';

import { GuideProgress } from '@Contexts/Trips/Domain/GuideProgress/GuideProgress';

/** Loads and saves travellers' progress in visits' guides, one per traveller and visit (ADR 239). */
export interface IGuideProgressRepository {
  /** A traveller's progress in a visit's guide, or null before they started it. */
  find(visitId: string, accountId: string): Promise<GuideProgress | null>;
  /** Saves it at the version it was read at; one changed since, or a second for the same traveller and visit, is a ConcurrencyConflict. */
  save(progress: GuideProgress): Promise<IResult<undefined>>;
  /** Moves every traveller's progress in a visit's guide with the guide (ADR 243): into its trip, or to an agenda (null). */
  moveVisit(visitId: string, tripId: string | null): Promise<void>;
  /** Forgets every traveller's progress in a visit's guide, once the guide is gone. */
  forgetVisit(visitId: string): Promise<void>;
}
