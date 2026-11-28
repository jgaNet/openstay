import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

import { ReinstateAccountCommandEvent } from './ReinstateAccountCommandEvent';

/**
 * An administrator reinstates a suspended account (request 66). Only an administrator may, and the guard refuses anyone else at once.
 * The aggregate refuses an account that is not suspended, or is closed; the account is saved at the version it was read at.
 */
export class ReinstateAccountCommandHandler extends CommandHandler<ReinstateAccountCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly queries: IAccountQueries,
    private readonly clock: () => Date,
  ) {
    super();
  }

  protected async guard(_: ReinstateAccountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.queries.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Accounts', 'Only an administrator reinstates an account'));
    }
    return Result.ok();
  }

  async execute({ payload }: ReinstateAccountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const account = await this.accounts.findById(payload.accountId);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const reinstated = account.reinstate({ by: by.data.value, note: payload.note, at: this.clock() });
    if (reinstated.isFailure()) return reinstated;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({ id: payload.accountId, status: 'active' });
  }
}
