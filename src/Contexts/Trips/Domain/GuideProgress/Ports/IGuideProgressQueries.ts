import { GuideProgressSnapshot } from '@Contexts/Trips/Domain/GuideProgress/DTOs';

/** What a traveller reads of their own progress in visits' guides (ADR 239): never a companion's. */
export interface IGuideProgressQueries {
  /** A traveller's progress in a visit's guide, or null before they started it. */
  find(visitId: string, accountId: string): Promise<GuideProgressSnapshot | null>;
  /** A traveller's progress in the guides of a trip's visits, by visit id. */
  ofTrip(tripId: string, accountId: string): Promise<Map<string, GuideProgressSnapshot>>;
  /** The owner's progress in the guides of the entries of their agenda (ADR 243), by entry id. */
  ofAgenda(accountId: string): Promise<Map<string, GuideProgressSnapshot>>;
}
