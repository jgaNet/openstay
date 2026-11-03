import { IStaysToCome } from '@Contexts/Accounts/Application/Ports/IStaysToCome';
import { IStaysToComeQueries } from '@Contexts/Booking/Domain/Booking/Ports/IStaysToComeQueries';

/**
 * Answers Accounts' StaysToCome port from Booking's read side, in Accounts' own words: a yes or a no, and no Booking type
 * reaches Accounts' Application layer (docs/adr/0051-closing-an-account.md).
 */
export class BookingStaysToCome implements IStaysToCome {
  constructor(private readonly stays: IStaysToComeQueries) {}

  hasStayToCome(accountId: string, at: Date): Promise<boolean> {
    return this.stays.hasStayToCome(accountId, at);
  }
}
