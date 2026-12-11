import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';

import { WelcomeAccountsCommandEvent } from './WelcomeAccountsCommandEvent';

/**
 * Gives its welcome stamp to every open account that has none, on the day of the start, from the one clock (ADR 145): like a real
 * stamp, it is dated the day it was stamped, not the day the account was made, which nothing kept. An account signing up meanwhile is
 * stamped by its sign-up; one closed meanwhile is refused by the aggregate and skipped. The answer is the accounts it stamped.
 */
export class WelcomeAccountsCommandHandler extends CommandHandler<WelcomeAccountsCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_: WelcomeAccountsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const today = dayOf(this.clock());
    const welcomed: string[] = [];
    for (const id of await this.accounts.findIdsNotWelcomed()) {
      const account = await this.accounts.findById(id);
      if (!account || account.welcomedOn !== null) continue;
      if (account.welcome({ today }).isFailure()) continue;
      const saved = await this.accounts.save(account);
      if (saved.isFailure()) return saved;
      this.publishDomainEvents(account, context);
      welcomed.push(id);
    }
    return Result.ok({ welcomed });
  }
}
