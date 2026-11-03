import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetPayoutScheduleCommandEvent } from '@Contexts/Payments/Application/Commands/SetPayoutSchedule/SetPayoutScheduleCommandEvent';
import { IPayoutAccounts } from '@Contexts/Payments/Application/Ports/IPayoutAccounts';

/**
 * A host's schedule of payouts is kept on their payout account (feature 47): the account decides whether the schedule is one it can keep,
 * and a host with no account yet is told to open one. The choice is stored with the version it was read at, so a change made at once is
 * re-decided from a fresh read.
 */
export class SetPayoutScheduleCommandHandler extends CommandHandler<SetPayoutScheduleCommandEvent> {
  constructor(private accounts: IPayoutAccounts) {
    super();
  }

  async execute({ payload }: SetPayoutScheduleCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const account = await this.accounts.load(caller.data.value);
    if (!account) return Result.fail(new NotFoundException('Payments', 'No payout account: open one first'));

    const set = account.setSchedule({ schedule: payload.schedule, weekday: payload.weekday });
    if (set.isFailure()) return set;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(account, context);

    return Result.ok({ schedule: account.schedule, weekday: account.weekday });
  }
}
