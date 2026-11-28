import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import {
  PayoutScheduleView,
  toPayoutScheduleView,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

import { SetPayoutScheduleCommandEvent } from './SetPayoutScheduleCommandEvent';

/**
 * Sets how the signed-in host is paid (ADR 49). The schedule is kept on the host's payout account, so a host who has none yet is refused
 * (the account is opened first, ADR 31); only a host has one. The schedule's values are the aggregate's to refuse. The answer is the
 * schedule that is now kept.
 */
export class SetPayoutScheduleCommandHandler extends CommandHandler<SetPayoutScheduleCommandEvent> {
  constructor(
    private readonly accounts: IPayoutAccountRepository,
    private readonly hosts: IHosts,
  ) {
    super();
  }

  async execute({ payload }: SetPayoutScheduleCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const account = await this.accounts.findByHost(hostId.data.value);
    if (!account) return Result.fail(new NotFoundException('Payments', 'The host has no payout account yet'));

    const set = account.setSchedule(payload.schedule, payload.weekday);
    if (set.isFailure()) return set;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok<PayoutScheduleView>(toPayoutScheduleView(account));
  }
}
