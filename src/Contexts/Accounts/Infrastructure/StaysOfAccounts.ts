import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IStaysToCome } from '@Contexts/Accounts/Application/Ports/IStaysToCome';

/**
 * Answers Accounts' StaysToCome port from Booking's read model: the account's bookings as traveller and as host, read when the
 * closing runs (ADR 52). Accounts owns the question; this is the only place Booking's read model is read for it.
 */
export class StaysOfAccounts implements IStaysToCome {
  constructor(private readonly bookings: IBookingQueries) {}

  hasStayToCome(accountId: string, at: Date): Promise<boolean> {
    return this.bookings.hasStayToCome(accountId, at);
  }
}
