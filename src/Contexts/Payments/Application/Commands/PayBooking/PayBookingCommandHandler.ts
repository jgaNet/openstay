import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';
import {
  PaymentAlreadyPaid,
  PaymentBookingCancelled,
  PaymentBookingLapsed,
  PaymentDeclaredDirectly,
} from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';

/**
 * The traveller pays what their booking owes. A payment under way is the one they are given again, and no second one is opened; a
 * paid one is refused, and so is one for a booking that lapsed (ADR 34). Otherwise the provider is asked for a payment of the total, with
 * the booking as its reference, under a key of OpenStay's own for this attempt, so two asks at once get one payment. Answers the
 * provider's payment id and its payUrl (ADR 32). A cancelled booking takes no payment either, not even one under way (ADR 35).
 */
export class PayBookingCommandHandler extends CommandHandler<PayBookingCommandEvent> {
  constructor(
    private payments: IPayments,
    private provider: IPaymentProvider,
  ) {
    super();
  }

  async execute({ payload }: PayBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const payment = await this.payments.loadForBooking(payload.bookingId);
    if (!payment || payment.payerId !== who) {
      return Result.fail(new NotFoundException('Payments', 'No payment is owed for this booking'));
    }
    if (payment.status === PaymentStatus.PAID) return Result.fail(new PaymentAlreadyPaid());
    // A total the host declared paid directly takes no payment through OpenStay, and the provider is not asked for one (feature 36).
    if (payment.status === PaymentStatus.DECLARED) return Result.fail(new PaymentDeclaredDirectly());
    // A booking that lapsed takes no payment, and the provider is not asked for one (ADR 34).
    if (payment.lapsed) return Result.fail(new PaymentBookingLapsed());
    if (payment.cancelled) return Result.fail(new PaymentBookingCancelled());

    const underWay = payment.underWay();
    if (underWay) return Result.ok(underWay);

    const asked = await this.provider.createPayment({
      amount: payment.amount,
      reference: payment.bookingId,
      idempotencyKey: `payment:${payment._id.value}:${payment.nextAttempt()}`,
    });
    if (asked.isFailure()) return asked;

    const started = payment.start({
      providerPaymentId: asked.data.id,
      payUrl: asked.data.payUrl,
      providerStatus: asked.data.status,
      amount: asked.data.amount,
    });
    if (started.isFailure()) return started;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(payment, context);

    return Result.ok({ paymentId: asked.data.id, payUrl: asked.data.payUrl });
  }
}
