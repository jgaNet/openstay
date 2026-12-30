import { IResult } from '@Architecture/Domain';

import { TakenGuide } from '@Contexts/Trips/Domain/TakenGuide/TakenGuide';

/** Loads and saves the visits that follow a shared guide (ADR 242), one per visit. */
export interface ITakenGuideRepository {
  /** The shared guide a visit follows, or null when it follows none. */
  findByVisit(visitId: string): Promise<TakenGuide | null>;
  /** The shared guides a trip's visits follow. */
  findByTrip(tripId: string): Promise<TakenGuide[]>;
  /** Whether any visit follows the guide: one its author removes then stays for them. */
  isTaken(guideId: string): Promise<boolean>;
  /** Saves it at the version it was read at, deleting it once left; a second for the same visit is a ConcurrencyConflict. */
  save(taken: TakenGuide): Promise<IResult<undefined>>;
}
