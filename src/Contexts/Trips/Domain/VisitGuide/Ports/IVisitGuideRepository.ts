import { IResult } from '@Architecture/Domain';

import { VisitGuide } from '@Contexts/Trips/Domain/VisitGuide/VisitGuide';

/** Loads and saves visits' guides, one per visit (ADR 238). */
export interface IVisitGuideRepository {
  /** The guide of a visit, or null when it has none. */
  findByVisit(visitId: string): Promise<VisitGuide | null>;
  /** The guides of a trip's visits. */
  findByTrip(tripId: string): Promise<VisitGuide[]>;
  /**
   * Saves the guide at the version it was read at, deleting it once removed; one changed since, or a second guide for the same visit,
   * is a ConcurrencyConflict.
   */
  save(guide: VisitGuide): Promise<IResult<undefined>>;
}
