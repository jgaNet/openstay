import { IResult } from '@Architecture/Domain';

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
  save(payment: Payment): Promise<IResult<undefined>>;
}
