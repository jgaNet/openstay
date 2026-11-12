import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

import { SuspendAccountCommandEvent } from './SuspendAccountCommandEvent';

/**
 * An administrator suspends an account (request 66). Only an administrator, which Accounts decides from ADMIN_EMAILS, may: the
 * guard refuses anyone else at once. The aggregate decides the rest (closed, already suspended, the administrator's own account,
 * the reason's length), and the account is saved at the version it was read at, so of two suspensions one wins.
 */
export class SuspendAccountCommandHandler extends CommandHandler<SuspendAccountCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly queries: IAccountQueries,
    private readonly clock: () => Date,
  ) {
    super();
  }

  protected async guard(_: SuspendAccountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.queries.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Accounts', 'Only an administrator suspends an account'));
    }
    return Result.ok();
  }

  async execute({ payload }: SuspendAccountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const account = await this.accounts.findById(payload.accountId);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const suspended = account.suspend({ by: by.data.value, reason: payload.reason, at: this.clock() });
    if (suspended.isFailure()) return suspended;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({ id: payload.accountId, status: 'suspended' });
  }
}
