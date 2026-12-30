import { IResult } from '@Architecture/Domain';

import { VisitGuide } from '@Contexts/Trips/Domain/VisitGuide/VisitGuide';

/** Loads and saves visits' guides, one per visit (ADR 238). */
export interface IVisitGuideRepository {
  /** The guide of a visit, or null when it has none; one retired from it (ADR 242) is no longer its. */
  findByVisit(visitId: string): Promise<VisitGuide | null>;
  /** A guide by its id, retired or not: the one a visit took (ADR 242). */
  findById(id: string): Promise<VisitGuide | null>;
  /** The guides that still owe a step's sound (ADR 240), the oldest first, at most `limit`. */
  owingVoices(limit: number): Promise<VisitGuide[]>;
  /** The guides of a trip's visits. */
  findByTrip(tripId: string): Promise<VisitGuide[]>;
  /**
   * Saves the guide at the version it was read at, deleting it once removed; one changed since, or a second guide for the same visit,
   * is a ConcurrencyConflict.
   */
  save(guide: VisitGuide): Promise<IResult<undefined>>;
}
