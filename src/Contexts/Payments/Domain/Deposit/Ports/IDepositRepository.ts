import { IResult } from '@Architecture/Domain';

import { Deposit } from '@Contexts/Payments/Domain/Deposit/Deposit';

/**
 * The deposits as aggregates, loaded and saved whole (the event-venues storm). A booking has one deposit at most, which storage holds
 * to. `findDueToHold` answers the sweep: the deposits asked whose hold day has come; `findDueToRelease` the deposits held whose day to
 * be let go of has come, without a damage declared, or whose provider's hold ends.
 */
export interface IDepositRepository {
  findByBooking(bookingId: string): Promise<Deposit | null>;
  findDueToHold(today: string, limit: number): Promise<Deposit[]>;
  findDueToRelease(today: string, limit: number): Promise<Deposit[]>;
  /** The deposits a damage was taken from whose amount is not yet paid to their host. */
  findOwedToHost(limit: number): Promise<Deposit[]>;
  save(deposit: Deposit): Promise<IResult<undefined>>;
}
