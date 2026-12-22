import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { IApprovals } from '@Contexts/Payments/Application/Ports/IApprovals';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';
import { digestOfDeposit } from '@Contexts/Payments/Domain/Deposit/DepositDigest';

import { WaiveDepositCommandEvent } from './WaiveDepositCommandEvent';

/**
 * The host of the venue, or a manager of its organisation, keeps the event without the deposit the provider could not hold (the
 * event-venues storm). Who may is asked of Listings through IListingActors; only a hold that failed is waived (DepositHoldNotFailed). The
 * answer is the deposit as it stands.
 */
export class WaiveDepositCommandHandler extends CommandHandler<WaiveDepositCommandEvent> {
  constructor(
    private readonly deposits: IDepositRepository,
    private readonly listingActors: IListingActors,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /**
   * Asked for with an approval (ADR 100), the decision uses it before its transaction, for this operation and the deposit's digest as
   * it stands now — a deposit that moved in between is a mismatch — and gives it back when the decision is then refused.
   */
  override async handle(
    operation: IOperation<WaiveDepositCommandEvent>,
  ): Promise<IOperation<WaiveDepositCommandEvent>> {
    const { payload } = operation.event;
    const accountId = operation.context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return super.handle(operation);

    const deposit = await this.deposits.findByBooking(payload.bookingId);
    const digest = deposit ? digestOfDeposit(deposit.toView()) : '';
    const used = await this.approvals.use(
      payload.approvalId,
      accountId,
      operation.context.auth.clientId ?? null,
      'WaiveDeposit',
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
  protected override runKey(event: WaiveDepositCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: WaiveDepositCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const deposit = await this.deposits.findByBooking(payload.bookingId);
    if (!deposit) return Result.fail(new NotFoundException('Payments', 'This booking has no deposit'));
    if (!(await this.listingActors.managesListing(deposit.listingId, by.data.value))) {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the venue, or a manager of its organisation, waives its deposit',
        ),
      );
    }

    const waived = deposit.waiveDeposit(by.data.value, this.clock());
    if (waived.isFailure()) return waived;
    const saved = await this.deposits.save(deposit);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(deposit, context);
    return Result.ok(deposit.toView());
  }
}
