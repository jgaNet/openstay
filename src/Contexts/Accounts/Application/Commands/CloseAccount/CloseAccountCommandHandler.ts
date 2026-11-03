import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { AccountHasStayToCome } from '@Contexts/Accounts/Domain/AccountExceptions';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IStaysToCome } from '@Contexts/Accounts/Application/Ports/IStaysToCome';
import { CloseAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/CloseAccount/CloseAccountCommandEvent';

/**
 * The signed-in account closes itself (feature 50, ADR 54). It is refused while a stay is to come, which Booking says through the port
 * this context owns. Otherwise the account is removed with its email and password, so it can no longer sign in and its email is free;
 * the removal records AccountClosed, which the contexts holding something of the account hear of after the commit.
 */
export class CloseAccountCommandHandler extends CommandHandler<CloseAccountCommandEvent> {
  constructor(
    private accounts: IAccounts,
    private staysToCome: IStaysToCome,
  ) {
    super();
  }

  async execute(_: CloseAccountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const account = await this.accounts.load(who);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    if (await this.staysToCome.hasStayToCome(who, new Date().toISOString())) {
      return Result.fail(new AccountHasStayToCome());
    }

    account.close();
    const removed = await this.accounts.remove(account);
    if (removed.isFailure()) return removed;
    this.publishDomainEvents(account, context);

    return Result.ok();
  }
}
