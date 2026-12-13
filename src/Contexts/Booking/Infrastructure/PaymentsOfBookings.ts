import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { PaymentStatusView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';

/**
 * Answers Booking's PaymentStatus port from Payments' read model: the status and the amounts of the booking's payment, as they
 * are kept there. Booking owns the question and the words it shows; Payments owns the payment, and this is the only place its
 * read model is read here (ADR 32).
 */
export class PaymentsOfBookings implements IPaymentStatus {
  constructor(private readonly payments: IPaymentQueries) {}

  async of(bookingId: string): Promise<PaymentStatusView | null> {
    const payment = await this.payments.findByBooking(bookingId);
    if (!payment) return null;
    const view: PaymentStatusView = {
      status: payment.status,
      amount: payment.amount,
      fee: payment.fee,
      refunded: payment.refunded,
      verified: payment.verified,
      disputed: payment.disputed,
      // The proof of transfer and its status as Payments derives it on Port Ouvert's clock (feature 73).
      transfer: payment.transfer,
    };
    const withDispute = payment.dispute === undefined ? view : { ...view, dispute: payment.dispute };
    const withRefund = payment.refund === undefined ? withDispute : { ...withDispute, refund: payment.refund };
    const withAction = payment.actionUrl === undefined ? withRefund : { ...withRefund, actionUrl: payment.actionUrl };
    return payment.dueBy === undefined ? withAction : { ...withAction, dueBy: payment.dueBy };
  }
}
