import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IStaysToCome } from '@Contexts/Accounts/Application/Ports/IStaysToCome';

import { CloseAccountCommandEvent } from './CloseAccountCommandEvent';

/**
 * Closes the caller's account. Accounts asks Booking whether a stay is to come for it, as traveller or as host, and the
 * account decides: refused while one is, and refused once it is closed (ADR 52). The fact is read when the command runs.
 */
export class CloseAccountCommandHandler extends CommandHandler<CloseAccountCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly staysToCome: IStaysToCome,
    private readonly clock: () => Date,
  ) {
    super();
  }

  async execute(_event: CloseAccountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const now = this.clock();
    const closed = account.close({ staysToCome: await this.staysToCome.hasStayToCome(by.data.value, now) });
    if (closed.isFailure()) return closed;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
