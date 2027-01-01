import { IResult } from '@Architecture/Domain';

import { Trip } from '@Contexts/Trips/Domain/Trip/Trip';

/** Loads and saves trips, and answers the facts a rule needs: a trip by its invitation, those holding a booking or a member. */
export interface ITripRepository {
  findById(id: string): Promise<Trip | null>;
  /** The trip whose invitation this is, deleted or not. */
  findByInvitation(invitation: string): Promise<Trip | null>;
  /** The trips, not deleted, a booking is attached to. */
  findByBooking(bookingId: string): Promise<Trip[]>;
  /** The trips, not deleted, an account is a member of, the oldest first. */
  findByMember(accountId: string): Promise<Trip[]>;
  /**
   * The trips, not deleted, whose next reminder still to be told falls on this day or before (the storm visit-reminder-push), the
   * earliest first, at most `limit`: what the reminders' sweep asks the trips whose reminders may be due.
   */
  findWithRemindersBy(day: string, limit: number): Promise<Trip[]>;
  /** Saves the trip at the version it was read at; a trip changed since is a ConcurrencyConflict. */
  save(trip: Trip): Promise<IResult<undefined>>;
}
