import { ActivityEntry } from '@Contexts/Distribution/Domain/Connection/DTOs';
import { ConnectionView, NotToldView } from '@Contexts/Distribution/Domain/Connection/ReadModels';

/** What the readers of connections read. Never an aggregate. */
export interface IConnectionQueries {
  /** The establishment's connection, whatever its status; null when it was never connected. */
  findByEstablishment(establishmentId: string): Promise<ConnectionView | null>;
  /** The connection of this id; null when there is none. */
  findById(connectionId: string): Promise<ConnectionView | null>;
  /** The connection's activity, the newest first; empty when there is none. */
  activityOf(connectionId: string): Promise<ActivityEntry[]>;
  /** The bookings noted as not told (no channel manager, a type not mapped), the newest first; empty when there are none. */
  notToldOf(connectionId: string): Promise<NotToldView[]>;
}
