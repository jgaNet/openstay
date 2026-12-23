import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { HoldAsked, askHold, holdAsAsked, releaseUnowned } from '@Contexts/Payments/Application/DepositHolds';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { ICardCheckRepository } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckRepository';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

import { HoldDepositsCommandEvent } from './HoldDepositsCommandEvent';

/** At most this many deposits are asked of the provider by one run. */
export const DEPOSIT_BATCH = 20;

/**
 * Holds the deposits asked whose day before the event has come (the event-venues storm), each on the card its traveller verified: the
 * provider's answer is held by the deposit, which records that it is held or that its hold failed, in the sweep's transaction. A provider's
 * silence leaves the deposit asked, for the next run; one deposit's silence does not stop the others.
 *
 * The provider is asked for the batch before the sweep's transaction opens (ADR 205), so the write lock never waits on it; the
 * transaction reads the batch again and hands each deposit the answer to its own asking. A deposit that moved in between — let go of,
 * waived, settled by its traveller's retry — is decided on what it is now: it takes no answer, and is left for the next run, which asks
 * again under its next key if it still waits for a hold. A sweep runs again anyway, so a conflict would only fail the deposits that
 * did not move.
 */
export class HoldDepositsCommandHandler extends CommandHandler<HoldDepositsCommandEvent> {
  constructor(
    private readonly deposits: IDepositRepository,
    private readonly checks: ICardCheckRepository,
    private readonly provider: IPaymentProvider,
    private readonly clock: Clock,
  ) {
    super();
  }

  /** The holds asked for the deposits due today, by their booking. */
  protected override async ask(): Promise<IResult<Map<string, HoldAsked>>> {
    const asked = new Map<string, HoldAsked>();
    for (const deposit of await this.deposits.findDueToHold(dayOf(this.clock()), DEPOSIT_BATCH)) {
      asked.set(deposit.bookingId, await askHold(deposit, this.checks, this.provider));
    }
    return Result.ok(asked);
  }

  async execute(event: HoldDepositsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const asked = await this.answerOf<Map<string, HoldAsked>>(event, context);
    if (asked.isFailure()) return asked;
    const at = this.clock();
    let held = 0;
    const answeredFor = new Set<string>();
    for (const deposit of await this.deposits.findDueToHold(dayOf(at), DEPOSIT_BATCH)) {
      const answered = holdAsAsked(deposit, asked.data.get(deposit.bookingId));
      if (answered) answeredFor.add(deposit.bookingId);
      if (!answered || answered.isFailure()) continue;
      const settled = deposit.settleHold(answered.data, at);
      if (settled.isFailure()) continue;
      const saved = await this.deposits.save(deposit);
      if (saved.isFailure()) continue;
      this.publishDomainEvents(deposit, context);
      held += 1;
    }
    // A hold made for a deposit that moved meanwhile is nobody's: it is released, rather than left on the traveller's card.
    for (const [bookingId, hold] of asked.data) {
      if (answeredFor.has(bookingId)) continue;
      await releaseUnowned(await this.deposits.findByBooking(bookingId), hold, this.provider);
    }
    return Result.ok({ held });
  }
}
