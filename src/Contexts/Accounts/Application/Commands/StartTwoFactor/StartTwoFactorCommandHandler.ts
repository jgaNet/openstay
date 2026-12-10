import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { ITwoFactorSecrets } from '@Contexts/Accounts/Application/Ports/ITwoFactorSecrets';

import { StartTwoFactorCommandEvent } from './StartTwoFactorCommandEvent';

/**
 * The signed-in account asks for a new secret (request 77). The port proposes it, the aggregate keeps it as the pending one (a new
 * request replaces it) and refuses it while two-factor sign-in is on. The answer is `{ secret }`, the secret the authenticator app
 * takes; nothing is on until the account confirms it.
 */
export class StartTwoFactorCommandHandler extends CommandHandler<StartTwoFactorCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly secrets: ITwoFactorSecrets,
    private readonly clock: () => Date,
  ) {
    super();
  }

  async execute(_: StartTwoFactorCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const started = account.startTwoFactor({ secret: this.secrets.secret(), at: this.clock() });
    if (started.isFailure()) return started;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({ secret: started.data });
  }
}
