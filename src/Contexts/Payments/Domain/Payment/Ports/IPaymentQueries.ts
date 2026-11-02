import { BookingRefundsView, PaymentView } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';

/** The payments as read models, for the bookings that show them and the travellers who pay. Never an aggregate. */
export interface IPaymentQueries {
  /** The booking's payment, or null while the booking owes nothing (a request still waiting for its host). */
  findByBooking(bookingId: string): Promise<PaymentView | null>;
  /** The refunds of the booking's payment, oldest first, with who may read them; null while the booking owes no payment. */
  findRefundsByBooking(bookingId: string): Promise<BookingRefundsView | null>;
}
