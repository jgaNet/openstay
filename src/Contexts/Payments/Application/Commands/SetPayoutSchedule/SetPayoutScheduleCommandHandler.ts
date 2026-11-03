import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetPayoutScheduleCommandEvent } from '@Contexts/Payments/Application/Commands/SetPayoutSchedule/SetPayoutScheduleCommandEvent';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { NoPayoutAccount, NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

/**
 * A host chooses how they are paid, on their own payout account (docs/adr/0048-weekly-payouts.md): a caller who is not a host is
 * refused, and so is a host with no account yet. The schedule itself is judged by the account. The payout sweep reads it.
 */
export class SetPayoutScheduleCommandHandler extends CommandHandler<SetPayoutScheduleCommandEvent> {
  constructor(
    private readonly accounts: IPayoutAccountRepository,
    private readonly hosts: IHosts,
  ) {
    super();
  }

  async execute(event: SetPayoutScheduleCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const hostId = caller.data.value;
    if (!(await this.hosts.isHost(hostId))) return Result.fail(new NotAHost());

    const account = await this.accounts.findByHost(hostId);
    if (!account) return Result.fail(new NoPayoutAccount());

    const set = account.setSchedule(event.payload);
    if (set.isFailure()) return set;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
