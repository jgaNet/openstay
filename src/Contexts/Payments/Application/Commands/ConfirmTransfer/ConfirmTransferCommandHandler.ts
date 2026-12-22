import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IDirectPaymentLedger } from '@Contexts/Payments/Application/Ports/IDirectPaymentLedger';
import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { TransferNotAwaitingHost } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { IApprovals } from '@Contexts/Payments/Application/Ports/IApprovals';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { digestOfPayment } from '@Contexts/Payments/Domain/Payment/PaymentDigest';

import { ConfirmTransferCommandEvent } from './ConfirmTransferCommandEvent';

/**
 * Confirms the booking's direct transfer, for the host of its listing or a manager of the listing's organisation (feature 73),
 * while its proof waits for them (proof-sent or unconfirmed). The payment is declared exactly as a host declares it (ADR 40): never
 * verified, never paid through the provider, no payout. The reaction to `PaymentDeclared` tells Booking, which stops the lapse. The
 * declaration is kept in the direct ledger at Akoste's clock, in the same transaction (feature 83, ADR 84).
 */
export class ConfirmTransferCommandHandler extends CommandHandler<ConfirmTransferCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly listingActors: IListingActors,
    private readonly clock: Clock,
    private readonly directs: IDirectPaymentLedger,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /**
   * Asked for with an approval (ADR 100), the decision uses it before its transaction, for this operation and the payment's digest as
   * it stands now — a payment that moved in between is a mismatch — and gives it back when the decision is then refused.
   */
  override async handle(
    operation: IOperation<ConfirmTransferCommandEvent>,
  ): Promise<IOperation<ConfirmTransferCommandEvent>> {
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
      operation.context.auth.clientId ?? null,
      'ConfirmTransfer',
      { id: payload.bookingId, arguments: {} },
      digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const decided = await super.handle(operation);
    await settleApproval(this.approvals, payload.approvalId, accountId, decided, this.clock());
    return decided;
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: ConfirmTransferCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: ConfirmTransferCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const payment = await this.payments.findByBooking(payload.bookingId);
    if (!payment) return Result.fail(new TransferNotAwaitingHost());

    const may =
      payment.listingId !== null && (await this.listingActors.managesListing(payment.listingId, by.data.value));
    if (!may) {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the listing, or a manager of its organisation, confirms or contests a transfer',
        ),
      );
    }

    const decided = payment.confirmTransfer(this.clock());
    if (decided.isFailure()) return decided;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    // The declaration is kept at the clock's moment, as the transfer's confirmation is; a booking is written once (feature 83).
    await this.directs.record(payment.bookingId, payment.amount, this.clock().toISOString());
    this.publishDomainEvents(payment, context);
    return Result.ok();
  }
}
