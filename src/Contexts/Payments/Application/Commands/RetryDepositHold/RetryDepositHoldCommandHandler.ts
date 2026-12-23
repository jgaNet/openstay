import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { HoldAsked, askHold, holdAsAsked } from '@Contexts/Payments/Application/DepositHolds';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { ICardCheckRepository } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckRepository';
import { NoVerifiedCard } from '@Contexts/Payments/Domain/Deposit/DepositExceptions';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

import { RetryDepositHoldCommandEvent } from './RetryDepositHoldCommandEvent';

/**
 * The traveller of a booking asks again for the deposit whose hold failed, on the card they verified since (the event-venues storm). Only
 * they may, only for a hold that failed, and only with a verified card (NoVerifiedCard); the provider's answer is the deposit's, held or
 * failed again. The answer is the deposit as it stands.
 *
 * The provider is asked before the transaction opens (ADR 205), and only for a caller the deposit lets ask, with a verified card: the
 * transaction then decides again on the deposit it reads. A deposit whose hold was asked again in between, under another key, is a
 * conflict: the client reads it and tries again, and the provider is asked under the key it waits for then.
 */
export class RetryDepositHoldCommandHandler extends CommandHandler<RetryDepositHoldCommandEvent> {
  constructor(
    private readonly deposits: IDepositRepository,
    private readonly checks: ICardCheckRepository,
    private readonly provider: IPaymentProvider,
    private readonly clock: Clock,
  ) {
    super();
  }

  /** The hold asked for the deposit, when its traveller may ask it again; null when they may not, and nothing was asked. */
  protected override async ask(
    { payload }: RetryDepositHoldCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<HoldAsked | null>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.ok(null);
    const deposit = await this.deposits.findByBooking(payload.bookingId);
    if (!deposit || deposit.checkRetryBy(by.data.value).isFailure()) return Result.ok(null);
    const check = await this.checks.findByAccount(deposit.travellerId);
    if (!check || check.status !== 'verified') return Result.ok(null);
    return Result.ok(await askHold(deposit, this.checks, this.provider));
  }

  async execute(event: RetryDepositHoldCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { payload } = event;
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const deposit = await this.deposits.findByBooking(payload.bookingId);
    if (!deposit) return Result.fail(new NotFoundException('Payments', 'This booking has no deposit'));
    const may = deposit.checkRetryBy(by.data.value);
    if (may.isFailure()) return may;

    const check = await this.checks.findByAccount(deposit.travellerId);
    if (!check || check.status !== 'verified') return Result.fail(new NoVerifiedCard());

    const asked = await this.answerOf<HoldAsked | null>(event, context);
    if (asked.isFailure()) return asked;
    const answered = holdAsAsked(deposit, asked.data ?? undefined);
    if (!answered) {
      return Result.fail(
        new ConcurrencyConflictException('Payments', 'The deposit changed while its hold was asked', {
          bookingId: deposit.bookingId,
        }),
      );
    }
    if (answered.isFailure()) return answered;
    const settled = deposit.settleHold(answered.data, this.clock());
    if (settled.isFailure()) return settled;
    const saved = await this.deposits.save(deposit);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(deposit, context);
    return Result.ok(deposit.toView());
  }
}
