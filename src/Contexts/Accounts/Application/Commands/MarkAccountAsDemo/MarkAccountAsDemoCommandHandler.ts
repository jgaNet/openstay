import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

import { MarkAccountAsDemoCommandEvent } from './MarkAccountAsDemoCommandEvent';

/**
 * An administrator marks a host's account as a demo account, as a suspension is decided: only an administrator, which Accounts
 * decides from ADMIN_EMAILS, may, and the guard refuses anyone else at once. The aggregate refuses a closed account, one that is no
 * host's and one that is a demo account already; the account is saved at the version it was read at.
 */
export class MarkAccountAsDemoCommandHandler extends CommandHandler<MarkAccountAsDemoCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly queries: IAccountQueries,
    private readonly clock: () => Date,
  ) {
    super();
  }

  protected async guard(_: MarkAccountAsDemoCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.queries.isAdministrator(caller.data.value))) {
      return Result.fail(
        new NotAllowedException('Accounts', 'Only an administrator marks an account as a demo account'),
      );
    }
    return Result.ok();
  }

  async execute({ payload }: MarkAccountAsDemoCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const account = await this.accounts.findById(payload.accountId);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const marked = account.markAsDemo({ by: by.data.value, at: this.clock() });
    if (marked.isFailure()) return marked;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({ id: payload.accountId, demo: true });
  }
}
