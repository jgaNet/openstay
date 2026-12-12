import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { holdAtProvider } from '@Contexts/Payments/Application/DepositHolds';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { ICardCheckRepository } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckRepository';
import { NoVerifiedCard } from '@Contexts/Payments/Domain/Deposit/DepositExceptions';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

import { RetryDepositHoldCommandEvent } from './RetryDepositHoldCommandEvent';

/**
 * The traveller of a booking asks again for the deposit whose hold failed, on the card they verified since (the event-venues storm). Only
 * they may, only for a hold that failed, and only with a verified card (NoVerifiedCard); the provider's answer is the deposit's, held or
 * failed again. The answer is the deposit as it stands.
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

  async execute({ payload }: RetryDepositHoldCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const deposit = await this.deposits.findByBooking(payload.bookingId);
    if (!deposit) return Result.fail(new NotFoundException('Payments', 'This booking has no deposit'));
    const may = deposit.checkRetryBy(by.data.value);
    if (may.isFailure()) return may;

    const check = await this.checks.findByAccount(deposit.travellerId);
    if (!check || check.status !== 'verified') return Result.fail(new NoVerifiedCard());

    const answered = await holdAtProvider(deposit, this.checks, this.provider);
    if (answered.isFailure()) return answered;
    const settled = deposit.settleHold(answered.data, this.clock());
    if (settled.isFailure()) return settled;
    const saved = await this.deposits.save(deposit);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(deposit, context);
    return Result.ok(deposit.toView());
  }
}
