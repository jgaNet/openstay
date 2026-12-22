import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IDirectPaymentLedger } from '@Contexts/Payments/Application/Ports/IDirectPaymentLedger';
import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { PaymentNotDue } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { IApprovals } from '@Contexts/Payments/Application/Ports/IApprovals';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { digestOfPayment } from '@Contexts/Payments/Domain/Payment/PaymentDigest';

import { DeclarePaidDirectlyCommandEvent } from './DeclarePaidDirectlyCommandEvent';

/**
 * Declares the booking's payment paid directly, for the host of its listing or a manager of the listing's organisation (ADR 40). Who
 * may is asked of Listings through IListingActors when the command runs, as a host's refund is (ADR 36). The payment is declared, not
 * verified: the provider is never asked for it, and nothing is paid out of it. The reaction to `PaymentDeclared` tells Booking, which
 * stops the lapse. The declaration is kept in the direct ledger at Akoste's clock, in the same transaction (feature 83, ADR 84).
 */
export class DeclarePaidDirectlyCommandHandler extends CommandHandler<DeclarePaidDirectlyCommandEvent> {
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
    operation: IOperation<DeclarePaidDirectlyCommandEvent>,
  ): Promise<IOperation<DeclarePaidDirectlyCommandEvent>> {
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
      'DeclarePaidDirectly',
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
  protected override runKey(event: DeclarePaidDirectlyCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: DeclarePaidDirectlyCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const payment = await this.payments.findByBooking(payload.bookingId);
    if (!payment) return Result.fail(new PaymentNotDue());

    const may =
      payment.listingId !== null && (await this.listingActors.managesListing(payment.listingId, by.data.value));
    if (!may) {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the listing, or a manager of its organisation, declares a booking paid',
        ),
      );
    }

    const declared = payment.declarePaid();
    if (declared.isFailure()) return declared;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    // A declaration already made keeps its first moment: the ledger writes a booking once.
    await this.directs.record(payment.bookingId, payment.amount, this.clock().toISOString());
    this.publishDomainEvents(payment, context);
    return Result.ok();
  }
}
