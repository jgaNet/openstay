import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { holdAtProvider } from '@Contexts/Payments/Application/DepositHolds';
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

  async execute(_event: HoldDepositsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    let held = 0;
    for (const deposit of await this.deposits.findDueToHold(dayOf(at), DEPOSIT_BATCH)) {
      const answered = await holdAtProvider(deposit, this.checks, this.provider);
      if (answered.isFailure()) continue;
      const settled = deposit.settleHold(answered.data, at);
      if (settled.isFailure()) continue;
      const saved = await this.deposits.save(deposit);
      if (saved.isFailure()) continue;
      this.publishDomainEvents(deposit, context);
      held += 1;
    }
    return Result.ok({ held });
  }
}
