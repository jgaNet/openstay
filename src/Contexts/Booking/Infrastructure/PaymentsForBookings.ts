import { BookingPayment } from '@Contexts/Booking/Application/ReadModel/BookingPayment';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { IPaymentStatuses } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentStatuses';

/** A booking's payment, answered from Payments' read port: Booking keeps no copy of it (ADR 32). */
export class PaymentsForBookings implements IPaymentStatus {
  constructor(private payments: IPaymentStatuses) {}

  async statusOf(bookingId: string): Promise<BookingPayment | null> {
    return this.payments.statusOf(bookingId);
  }
}
