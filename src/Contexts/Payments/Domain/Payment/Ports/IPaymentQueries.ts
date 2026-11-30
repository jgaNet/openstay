import {
  BookingRefundsView,
  ClaimRefundView,
  RefundableView,
  PaymentView,
  TransferProofFileView,
} from '@Contexts/Payments/Domain/Payment/PaymentReadModels';

/** The payments as read models, for the bookings that show them and the travellers who pay. Never an aggregate. */
export interface IPaymentQueries {
  /** The booking's payment, or null while the booking owes nothing (a request still waiting for its host). */
  findByBooking(bookingId: string): Promise<PaymentView | null>;
  /** The refunds of the booking's payment, oldest first, with who may read them; null while the booking owes no payment. */
  findRefundsByBooking(bookingId: string): Promise<BookingRefundsView | null>;
  /** What a refund of the booking's payment may still take, as the payment decides it now; null while the booking owes no payment (ADR 100). */
  findRefundableByBooking(bookingId: string): Promise<RefundableView | null>;
  /** The refund a claim decided for the traveller owes or has been paid; null while the claim has none (request 72). */
  findClaimRefund(claimId: string): Promise<ClaimRefundView | null>;
  /** The proof of transfer of the booking, its bytes and who may download it; null while it has none (feature 73). */
  findTransferProofFile(bookingId: string): Promise<TransferProofFileView | null>;
  /** How many payments at the provider failed from `from` (included) to `to` (excluded), instants as ISO strings, each payment once (feature 99). */
  countFailedBetween(from: string, to: string): Promise<number>;
  /**
   * How many paid payments owe their host something whose check-in has begun by `day` (YYYY-MM-DD, UTC), have no live payout, and wait because
   * their host has no enabled payout account or because the payment is disputed (feature 99). A payment waiting only for its host's weekday is not.
   */
  countHeldPayouts(day: string): Promise<number>;
}
