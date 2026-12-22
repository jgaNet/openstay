import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { Clock } from '@SharedKernel/Application/Clock';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { PaymentNotPaid } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';
import { IApprovals } from '@Contexts/Payments/Application/Ports/IApprovals';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { digestOfRefund } from '@Contexts/Payments/Domain/Payment/RefundDigest';

import { RefundBookingCommandEvent } from './RefundBookingCommandEvent';

/**
 * Refunds part of a paid booking for the host of its listing, or a manager of the listing's organisation (ADR 36). Who may is asked
 * of Listings through IListingActors when the command runs; the refund is decided on the payment as it is read now, so that the
 * second of two refunds made at once is decided on the first, and refused when together they would be more than was paid. The
 * refund is owed, and the sweep asks the provider for it. The operation answers the refund's id.
 *
 * A refund asked for with an approval (ADR 100) uses it before its transaction: the approval must be the caller's, granted, still
 * valid, never used, for this operation and for the refund's digest as it is now — the booking, the amount, the currency and what
 * is still refundable; a refund decided in between is a mismatch. A refund the command then refuses gives the approval back.
 */
export class RefundBookingCommandHandler extends CommandHandler<RefundBookingCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly payouts: IPayoutRepository,
    private readonly listingActors: IListingActors,
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
  ) {
    super();
  }

  override async handle(
    operation: IOperation<RefundBookingCommandEvent>,
  ): Promise<IOperation<RefundBookingCommandEvent>> {
    const { payload } = operation.event;
    const accountId = operation.context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return super.handle(operation);

    const payment = await this.payments.findByBooking(payload.bookingId);
    const digest = payment
      ? digestOfRefund({
          bookingId: payload.bookingId,
          amount: payload.amount,
          currency: payment.currency,
          refundable: payment.refundable,
        })
      : '';
    const used = await this.approvals.use(
      payload.approvalId,
      accountId,
      operation.context.auth.clientId ?? null,
      'RefundBooking',
      { id: payload.bookingId, arguments: { amount: payload.amount, reason: payload.reason } },
      digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const refunded = await super.handle(operation);
    await settleApproval(this.approvals, payload.approvalId, accountId, refunded, this.clock());
    return refunded;
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: RefundBookingCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: RefundBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const payment = await this.payments.findByBooking(payload.bookingId);
    if (!payment) return Result.fail(new PaymentNotPaid());

    const may =
      payment.listingId !== null && (await this.listingActors.managesListing(payment.listingId, by.data.value));
    if (!may) {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the listing, or a manager of its organisation, refunds a booking',
        ),
      );
    }

    const refund = payment.refundByHost(
      {
        amount: payload.amount,
        reason: payload.reason,
        by: by.data.value,
        payoutOpened: await this.payouts.hasLivePayout(payload.bookingId),
      },
      this.clock(),
    );
    if (refund.isFailure()) return refund;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok({ id: refund.data.id });
  }
}
