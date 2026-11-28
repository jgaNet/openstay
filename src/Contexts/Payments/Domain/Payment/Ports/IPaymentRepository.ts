import { IResult } from '@Architecture/Domain';

import { Weekday } from '@Contexts/Payments/Domain/PayoutAccount/DTOs';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

/**
 * The payments as aggregates, loaded and saved whole. `findByBooking` answers the one fact about the collection the rule of one
 * payment per booking needs; `findByProviderPaymentId` finds the payment a provider's event is about.
 */
export interface IPaymentRepository {
  findByBooking(bookingId: string): Promise<Payment | null>;
  findByProviderPaymentId(providerPaymentId: string): Promise<Payment | null>;
  /** The payments whose refund is owed and not yet asked of the provider, the oldest first: at most `limit` of them (ADR 34). */
  findOwedRefunds(limit: number): Promise<Payment[]>;
  /**
   * The paid payments whose stay has begun on or before `day` (YYYY-MM-DD, UTC), whose host has an enabled payout account that is paid on
   * `weekday` (ADR 49: every day for a daily host, the host's weekday for a weekly one), and which have no live payout (one owed, pending
   * or paid; a failed one leaves the booking open, ADR 38), oldest first. Whether anything is owed is the payment's to say. Every such
   * payment is answered: the sweep groups them by host, so no host's list is cut short.
   */
  findPayableToHosts(day: string, weekday: Weekday): Promise<Payment[]>;
  save(payment: Payment): Promise<IResult<undefined>>;
}
