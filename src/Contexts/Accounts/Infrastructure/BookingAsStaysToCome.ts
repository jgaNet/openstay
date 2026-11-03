import { IStaysToCome } from '@Contexts/Accounts/Application/Ports/IStaysToCome';
import { IStaysToComeRecords } from '@Contexts/Booking/Domain/Ports/IStaysToComeRecords';

/**
 * Whether an account has a stay to come, answered by Booking's read port: Accounts keeps none of the bookings, and asks in its own
 * words through the port it owns (feature 50, ADR 54).
 */
export class BookingAsStaysToCome implements IStaysToCome {
  constructor(private records: IStaysToComeRecords) {}

  hasStayToCome(accountId: string, at: string): Promise<boolean> {
    return this.records.hasStayToCome(accountId, at);
  }
}
