import { BookingPaymentStatus } from '@Contexts/Booking/Application/ReadModel/BookingPayment';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { IPaymentStatuses } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentStatuses';

/** A booking's payment, answered from Payments' read port: Booking keeps no copy of it (ADR 32, ADR 35). */
export class PaymentsForBookings implements IPaymentStatus {
  constructor(private payments: IPaymentStatuses) {}

  async statusOf(bookingId: string): Promise<BookingPaymentStatus | null> {
    return this.payments.statusOf(bookingId);
  }
}
