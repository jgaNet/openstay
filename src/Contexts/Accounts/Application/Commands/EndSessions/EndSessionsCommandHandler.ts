import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';

import { EndSessionsCommandEvent } from './EndSessionsCommandEvent';

/**
 * The person ends every session of the account (ADR 155): the epoch moves on, so every token issued before is refused, on every
 * device, the caller's too, and an administrator's acting session with them. Only the person asks it: neither a client acting for
 * them nor an administrator acting as them.
 */
export class EndSessionsCommandHandler extends CommandHandler<EndSessionsCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly clock: () => Date,
  ) {
    super();
  }

  async execute(_event: EndSessionsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const ended = account.endSessions({ at: this.clock() });
    if (ended.isFailure()) return ended;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
