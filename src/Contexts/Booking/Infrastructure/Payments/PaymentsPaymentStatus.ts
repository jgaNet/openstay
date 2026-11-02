import { BookingPayment, IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

/** Answers Booking's PaymentStatus port from Payments' read model, in Booking's own words. */
export class PaymentsPaymentStatus implements IPaymentStatus {
  constructor(private readonly payments: IPaymentQueries) {}

  async paymentOf(bookingId: string): Promise<BookingPayment | undefined> {
    const payment = await this.payments.ofBooking(bookingId);
    if (!payment) return undefined;

    return {
      status: payment.status === 'paid' || payment.status === 'pending' ? payment.status : 'due',
      amount: payment.amount,
      fee: payment.fee,
    };
  }
}
