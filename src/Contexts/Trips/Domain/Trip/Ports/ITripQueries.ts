import { TripSnapshot } from '@Contexts/Trips/Domain/Trip/DTOs';
import { TripCalendarSource, TripSummaryView } from '@Contexts/Trips/Domain/Trip/ReadModels';

/** What the readers of trips read. */
export interface ITripQueries {
  /** A trip as it is kept, not deleted, or null. */
  findRecord(id: string): Promise<TripSnapshot | null>;
  /** The trip a member's calendar secret reads, or null once the member left or the secret was renewed. */
  findCalendar(secret: string): Promise<TripCalendarSource | null>;
  /** The trip an invitation is to, not deleted, or null. */
  findByInvitation(invitation: string): Promise<TripSnapshot | null>;
  /** The trip shared by this key (the storm trip-review), not deleted, or null once it is no more shared. */
  findByShareKey(key: string): Promise<TripSnapshot | null>;
  /** The trips an account is a member of, the soonest first. */
  listByMember(accountId: string): Promise<TripSummaryView[]>;
}
