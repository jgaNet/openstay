import { PaymentStatusView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';

/**
 * A booking's payment as Booking shows it: whether it is due, under way or paid, and the amounts. Booking owns the question;
 * the answer is read from Payments' read model through an adapter, and is null for a booking Payments owes nothing for, such
 * as a request still waiting for its host (ADR 32).
 */
export interface IPaymentStatus {
  of(bookingId: string): Promise<PaymentStatusView | null>;
}
