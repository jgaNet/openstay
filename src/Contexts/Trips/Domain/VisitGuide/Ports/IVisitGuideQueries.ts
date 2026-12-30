import { VisitGuideSnapshot } from '@Contexts/Trips/Domain/VisitGuide/DTOs';
import { VisitGuideSummary } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';

/** What the readers of visits' guides read (ADR 238). */
export interface IVisitGuideQueries {
  /** The guide of a visit, as it is kept, or null when it has none. */
  findByVisit(visitId: string): Promise<VisitGuideSnapshot | null>;
  /** What a trip says of its visits' guides, by visit id; a visit without one is not in it. */
  summariesOfTrip(
    tripId: string,
  ): Promise<Map<string, Omit<VisitGuideSummary, 'completedSteps'> & { stepIds: string[] }>>;
}
