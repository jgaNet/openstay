import { VisitGuideSnapshot } from '@Contexts/Trips/Domain/VisitGuide/DTOs';
import { GuideRatingView, SharedGuideCard, VisitGuideSummary } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';

/** What the readers of visits' guides read (ADR 238). */
export interface IVisitGuideQueries {
  /** The guide of a visit, as it is kept, or null when it has none of its own. */
  findByVisit(visitId: string): Promise<VisitGuideSnapshot | null>;
  /** The shared guide a visit took (ADR 242), as its author keeps it, or null when it took none. */
  takenByVisit(visitId: string): Promise<VisitGuideSnapshot | null>;
  /**
   * The guides other trips shared of a card (ADR 242), the best rated first (by their average, then by how many rated them, then the
   * first shared), each with its author's id; a trip's own are not in it.
   */
  sharedOf(sourceId: string, exceptTripId: string): Promise<(Omit<SharedGuideCard, 'author'> & { authorId: string })[]>;
  /** How a guide is rated (ADR 242), and the stars a person gave it, if they did. */
  ratingOf(guideId: string, accountId: string): Promise<GuideRatingView & { stars: number | null }>;
  /** What an agenda says of its entries' guides (ADR 243), by entry id; an entry without one is not in it. */
  summariesOfAgenda(
    ownerId: string,
  ): Promise<Map<string, Omit<VisitGuideSummary, 'completedSteps'> & { stepIds: string[] }>>;
  /** What a trip says of its visits' guides, its own and those it took, by visit id; a visit without one is not in it. */
  summariesOfTrip(
    tripId: string,
  ): Promise<Map<string, Omit<VisitGuideSummary, 'completedSteps'> & { stepIds: string[] }>>;
}
