import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { releaseAtProvider, payCapturedToHost } from '@Contexts/Payments/Application/DepositHolds';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

import { ReleaseDepositsCommandEvent } from './ReleaseDepositsCommandEvent';

/** At most this many deposits are let go of, and as many paid to their hosts, by one run. */
export const RELEASE_BATCH = 20;

/**
 * Lets go of the deposits held whose day has come — three days after the event when no damage was declared, or when the provider's hold
 * ends with a damage still undecided — at the provider first, then on the deposit, which records it (the event-venues storm). It also pays
 * each host what a decided damage took and is still owed, once their payout account is enabled. A provider's silence leaves a deposit for
 * the next run; one deposit's silence does not stop the others.
 */
export class ReleaseDepositsCommandHandler extends CommandHandler<ReleaseDepositsCommandEvent> {
  constructor(
    private readonly deposits: IDepositRepository,
    private readonly accounts: IPayoutAccountRepository,
    private readonly provider: IPaymentProvider,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_event: ReleaseDepositsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    let released = 0;
    for (const deposit of await this.deposits.findDueToRelease(dayOf(at), RELEASE_BATCH)) {
      if (!deposit.dueToRelease(dayOf(at))) continue;
      const atProvider = await releaseAtProvider(deposit, this.provider);
      if (atProvider.isFailure()) continue;
      const letGo = deposit.letGoOfHold(at);
      if (letGo.isFailure()) continue;
      const saved = await this.deposits.save(deposit);
      if (saved.isFailure()) continue;
      this.publishDomainEvents(deposit, context);
      released += 1;
    }

    let paid = 0;
    for (const deposit of await this.deposits.findOwedToHost(RELEASE_BATCH)) {
      await payCapturedToHost(deposit, this.accounts, this.provider, at);
      if (deposit.owedToHost) continue;
      const saved = await this.deposits.save(deposit);
      if (saved.isSuccess()) paid += 1;
    }
    return Result.ok({ released, paid });
  }
}
