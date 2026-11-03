import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { AccountHasStaysToCome } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';
import { IStaysToCome } from '@Contexts/Accounts/Application/Ports/IStaysToCome';
import { CloseAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/CloseAccount/CloseAccountCommandEvent';

/**
 * The signed-in account closes itself. It is refused while a stay is to come, as traveller or as host, which Booking answers
 * through the StaysToCome port; otherwise the account forgets its email and password and records its closing
 * (docs/adr/0051-closing-an-account.md). The rest of what it held is Listings' and Booking's to forget, in their reactions.
 */
export class CloseAccountCommandHandler extends CommandHandler<CloseAccountCommandEvent> {
  constructor(
    private readonly accounts: IAccountRepository,
    private readonly staysToCome: IStaysToCome,
  ) {
    super();
  }

  async execute(_: CloseAccountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;

    const at = new Date();
    const account = await this.accounts.findById(caller.data);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found', { id: caller.data.value }));

    if (await this.staysToCome.hasStayToCome(caller.data.value, at)) {
      return Result.fail(new AccountHasStaysToCome({ accountId: caller.data.value }));
    }

    const closed = account.close(at);
    if (closed.isFailure()) return closed;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
