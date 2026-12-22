import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

import { UnmarkAccountAsTesterCommandEvent } from './UnmarkAccountAsTesterCommandEvent';

/**
 * An administrator removes the test mark of an account: only an administrator may, and the guard refuses anyone else at once. The
 * aggregate refuses an account that is no test account; the account is saved at the version it was read at.
 */
export class UnmarkAccountAsTesterCommandHandler extends CommandHandler<UnmarkAccountAsTesterCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly queries: IAccountQueries,
    private readonly clock: () => Date,
  ) {
    super();
  }

  protected async guard(_: UnmarkAccountAsTesterCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.queries.isAdministrator(caller.data.value))) {
      return Result.fail(
        new NotAllowedException('Accounts', 'Only an administrator removes the test mark of an account'),
      );
    }
    return Result.ok();
  }

  async execute({ payload }: UnmarkAccountAsTesterCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const account = await this.accounts.findById(payload.accountId);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const unmarked = account.unmarkAsTester({ by: by.data.value, at: this.clock() });
    if (unmarked.isFailure()) return unmarked;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({ id: payload.accountId, tester: false });
  }
}
