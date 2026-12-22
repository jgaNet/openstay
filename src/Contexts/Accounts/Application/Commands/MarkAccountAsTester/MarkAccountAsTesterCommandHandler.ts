import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

import { MarkAccountAsTesterCommandEvent } from './MarkAccountAsTesterCommandEvent';

/**
 * An administrator marks an account as a test account (ADR 212), as a demo account is marked: only an administrator, which Accounts
 * decides from ADMIN_EMAILS, may, and the guard refuses anyone else at once. The aggregate refuses a closed account and one that is a
 * test account already; the account is saved at the version it was read at.
 */
export class MarkAccountAsTesterCommandHandler extends CommandHandler<MarkAccountAsTesterCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly queries: IAccountQueries,
    private readonly clock: () => Date,
  ) {
    super();
  }

  protected async guard(_: MarkAccountAsTesterCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.queries.isAdministrator(caller.data.value))) {
      return Result.fail(
        new NotAllowedException('Accounts', 'Only an administrator marks an account as a test account'),
      );
    }
    return Result.ok();
  }

  async execute({ payload }: MarkAccountAsTesterCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const account = await this.accounts.findById(payload.accountId);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const marked = account.markAsTester({ by: by.data.value, at: this.clock() });
    if (marked.isFailure()) return marked;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({ id: payload.accountId, tester: true });
  }
}
