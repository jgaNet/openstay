import { JourneyView } from '@Contexts/Journeys/Domain/Journey/ReadModels';

/** What the readers of journeys read: an owner's own journeys, and nobody else's. */
export interface IJourneyQueries {
  /** The journey of this id if this account owns it; null when there is none or it is another account's. */
  findOwned(id: string, ownerId: string): Promise<JourneyView | null>;
  /** The journeys an account owns, open or not, the latest changed first (the latest started first among equals). */
  listByOwner(ownerId: string): Promise<JourneyView[]>;
}
