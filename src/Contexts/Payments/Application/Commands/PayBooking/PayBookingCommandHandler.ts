import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IApprovals } from '@Contexts/Payments/Application/Ports/IApprovals';
import { IBookingTotals } from '@Contexts/Payments/Application/Ports/IBookingTotals';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import {
  PaymentAlreadyPaid,
  PaymentBookingLapsed,
  PaymentDeclaredDirectly,
  PaymentNotDue,
  PaymentTransferAwaitingHost,
} from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { PaymentOffer } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { digestOfPayment } from '@Contexts/Payments/Domain/Payment/PaymentDigest';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { PayBookingCommandEvent } from './PayBookingCommandEvent';

/**
 * Asks the provider for the payment of the booking's total, for the traveller who made the booking, and answers the provider's
 * payment id and the page to pay on, and the page to act on while the payment waits for the traveller's action (ADR 33). A
 * payment under way is the same payment: asking again asks the provider for nothing. The
 * provider is asked under the payment's attempt key, so a retry after a crash finds its first payment and never a second one
 * (ADR 32). A booking that owes nothing, or is paid, is refused, and so is one whose total Booking now states otherwise than the
 * payment's amount: a move the payment has not followed yet is never paid at the old total (`totals`, ADR 156).
 *
 * A payment asked for with an approval (ADR 100, ADR 112) uses it before its transaction: the approval must be the caller's,
 * granted, still valid, never used, for this operation and for the payment's digest as it stands — the booking, its status, its
 * amount and currency, what was refunded, its transfer's state. A payment the command then refuses gives the approval back. The
 * person then pays at the provider's page the command answers: nothing is charged here.
 */
export class PayBookingCommandHandler extends CommandHandler<PayBookingCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly provider: IPaymentProvider,
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
    private readonly totals: IBookingTotals,
  ) {
    super();
  }

  override async handle(operation: IOperation<PayBookingCommandEvent>): Promise<IOperation<PayBookingCommandEvent>> {
    const { payload } = operation.event;
    const accountId = operation.context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return super.handle(operation);

    const payment = await this.payments.findByBooking(payload.bookingId);
    const digest = payment
      ? digestOfPayment({
          bookingId: payload.bookingId,
          status: payment.status,
          amount: payment.amount,
          currency: payment.currency,
          refunded: payment.refunded,
          transferStatus: payment.transfer?.status ?? null,
        })
      : '';
    const used = await this.approvals.use(
      payload.approvalId,
      accountId,
      'PayBooking',
      { id: payload.bookingId, arguments: {} },
      digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const started = await super.handle(operation);
    await settleApproval(this.approvals, payload.approvalId, accountId, started, this.clock());
    return started;
  }

  async execute({ payload }: PayBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const payment = await this.payments.findByBooking(payload.bookingId);
    if (!payment) return Result.fail(new PaymentNotDue());

    const may = payment.checkPayBy(by.data.value);
    if (may.isFailure()) return may;
    // A booking that lapsed is no longer paid: a payment that succeeds for it is refunded (ADR 34).
    if (payment.lapsed) return Result.fail(new PaymentBookingLapsed());
    if (payment.status === 'paid') return Result.fail(new PaymentAlreadyPaid());
    // A booking cancelled before it was paid owes nothing (ADR 35): the provider is not asked for it.
    if (payment.cancelled && payment.status === 'due') return Result.fail(new PaymentNotDue());
    // A booking the host declared paid directly is not paid through Akoste: the provider is not asked for it (ADR 40).
    if (payment.status === 'declared') return Result.fail(new PaymentDeclaredDirectly());
    if (payment.status === 'pending' || payment.status === 'requires_action') return Result.ok(offerOf(payment));
    // While the host side checks a proof of transfer, the provider is not asked for the booking (feature 73).
    if (payment.transferAwaitsHost) return Result.fail(new PaymentTransferAwaitingHost());
    // A move Booking committed and Payments has not heard yet: the provider is never asked for the old total (ADR 156).
    const follows = payment.checkFollows(await this.totals.totalOf(payment.bookingId));
    if (follows.isFailure()) return follows;

    const asked = await this.provider.createPayment({
      amount: payment.amount,
      currency: payment.currency,
      reference: payment.bookingId,
      idempotencyKey: payment.providerIdempotencyKey,
    });
    if (asked.isFailure()) return asked;

    const started = payment.start(asked.data);
    if (started.isFailure()) return started;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok(offerOf(payment));
  }
}

function offerOf(payment: Payment): PaymentOffer {
  const offer: PaymentOffer = { paymentId: payment.providerPaymentId ?? '', payUrl: payment.payUrl ?? '' };
  return payment.actionUrl === null ? offer : { ...offer, actionUrl: payment.actionUrl };
}
