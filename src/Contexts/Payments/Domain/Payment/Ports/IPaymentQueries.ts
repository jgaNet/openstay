import {
  BookingRefundsView,
  ClaimRefundView,
  PaymentView,
  TransferProofFileView,
} from '@Contexts/Payments/Domain/Payment/PaymentReadModels';

/** The payments as read models, for the bookings that show them and the travellers who pay. Never an aggregate. */
export interface IPaymentQueries {
  /** The booking's payment, or null while the booking owes nothing (a request still waiting for its host). */
  findByBooking(bookingId: string): Promise<PaymentView | null>;
  /** The refunds of the booking's payment, oldest first, with who may read them; null while the booking owes no payment. */
  findRefundsByBooking(bookingId: string): Promise<BookingRefundsView | null>;
  /** The refund a claim decided for the traveller owes or has been paid; null while the claim has none (request 72). */
  findClaimRefund(claimId: string): Promise<ClaimRefundView | null>;
  /** The proof of transfer of the booking, its bytes and who may download it; null while it has none (feature 73). */
  findTransferProofFile(bookingId: string): Promise<TransferProofFileView | null>;
}
