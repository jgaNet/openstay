import { Id, IResult } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Hold } from '@Contexts/Booking/Domain/Hold/Hold';

/**
 * Loads and saves holds. A hold is added once and then changed by its traveller's release or by a booking; each save is
 * at the version the hold was read at. The questions about the collection the rules need are answered here: how many
 * holds a traveller has running, and which of their running holds share a night with a stay.
 */
export interface IHoldRepository {
  /** The hold with this id, or undefined when there is none. */
  findById(id: Id): Promise<Hold | undefined>;
  /** The holds this traveller has running at `at`, soonest to end first: what closing the account releases. */
  runningOf(travellerId: string, at: Date): Promise<Hold[]>;
  /** How many holds this traveller has running at `at`. */
  countRunningFor(travellerId: string, at: Date): Promise<number>;
  /** The holds this traveller has running at `at` on this listing that share a night with the stay, soonest to end first. */
  runningSharing(travellerId: string, listingId: string, stay: NightRange, at: Date): Promise<Hold[]>;
  /**
   * Stores the hold: added at its first save, then changed at the version + 1. A stale version is a ConcurrencyConflict;
   * a hold that cannot be stored is a failed result, never thrown.
   */
  save(hold: Hold): Promise<IResult<unknown>>;
}
