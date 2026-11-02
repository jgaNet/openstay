import { BookingPayment, IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

/** Answers Booking's PaymentStatus port from Payments' read model, in Booking's own words. */
export class PaymentsPaymentStatus implements IPaymentStatus {
  constructor(private readonly payments: IPaymentQueries) {}

  async paymentOf(bookingId: string): Promise<BookingPayment | undefined> {
    const payment = await this.payments.ofBooking(bookingId);
    if (!payment) return undefined;

    const status = payment.status;
    const refund = refundOf(payment.refund);
    const money = {
      verified: status === 'paid',
      amount: payment.amount,
      fee: payment.fee,
      refunded: payment.refunded,
      ...(refund ? { refund } : {}),
      disputed: payment.disputed,
      ...(payment.disputeOutcome ? { dispute: { outcome: payment.disputeOutcome } } : {}),
    };
    if (status === 'requires_action' && payment.actionUrl !== null) {
      return { status, ...money, actionUrl: payment.actionUrl };
    }
    return { status: status === 'paid' || status === 'pending' || status === 'declared' ? status : 'due', ...money };
  }
}

function refundOf(state: string | null): BookingPayment['refund'] {
  return state === 'owed' || state === 'pending' || state === 'refunded' ? state : undefined;
}
