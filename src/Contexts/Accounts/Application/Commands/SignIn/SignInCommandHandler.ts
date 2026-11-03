import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { ITokenIssuer } from '@Contexts/Accounts/Application/Ports/ITokenIssuer';
import { SignInCommandEvent } from '@Contexts/Accounts/Application/Commands/SignIn/SignInCommandEvent';

/**
 * Signing in checks the credentials and answers a token; nothing changes and nothing is recorded,
 * so no domain event is published. It is answered at once (see Module.getCommand). A malformed
 * email, an unknown one and a wrong password are refused with the same answer, so nobody learns
 * which emails have accounts.
 */
export class SignInCommandHandler extends CommandHandler<SignInCommandEvent> {
  constructor(
    private readonly accounts: IAccountRepository,
    private readonly hasher: IPasswordHasher,
    private readonly tokens: ITokenIssuer,
  ) {
    super();
  }

  async execute(event: SignInCommandEvent, _: ExecutionContext): Promise<IResult<unknown>> {
    const refused = () => Result.fail(new NotAllowedException('Accounts', 'Wrong email or password'));

    const email = Email.create(event.payload.email);
    if (email.isFailure()) return refused();

    const account = await this.accounts.findByEmail(email.data);
    // A closed account has no email and no password: it is refused as an unknown one (docs/adr/0051).
    if (!account || account.passwordHash === undefined) return refused();

    if (!(await this.hasher.matches(event.payload.password, account.passwordHash))) return refused();

    return Result.ok({ token: this.tokens.issue(account.id.value) });
  }
}
