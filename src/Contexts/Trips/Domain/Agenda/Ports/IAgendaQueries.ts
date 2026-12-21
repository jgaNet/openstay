import { AgendaSnapshot } from '@Contexts/Trips/Domain/Agenda/DTOs';
import { TripSnapshot } from '@Contexts/Trips/Domain/Trip/DTOs';

/** What the readers of an agenda read (ADR 193). */
export interface IAgendaQueries {
  /** The agenda of an account, or null before it kept anything. */
  findByOwner(accountId: string): Promise<AgendaSnapshot | null>;
  /** The agenda a calendar secret reads, or null once it was renewed. */
  findByCalendarSecret(secret: string): Promise<AgendaSnapshot | null>;
  /** The trips, not deleted, an account is a member of, the soonest first, as they are kept. */
  tripsOfMember(accountId: string): Promise<TripSnapshot[]>;
}
