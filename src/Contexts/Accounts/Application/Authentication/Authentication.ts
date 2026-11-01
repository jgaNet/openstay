import { IResult, Result } from '@Architecture/Domain';
import { Email, Role } from '@SharedKernel/Domain';

import { InvalidCredentials } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';

/**
 * How someone proves who they are. Signing in is not a fact of the domain (the storm's hot spot):
 * it checks the credentials and answers a token; nothing changes, nothing is recorded, so it is
 * neither a command nor a query of the inventory, and it answers at once.
 */
export class Authentication {
  constructor(
    private readonly accounts: IAccountRepository,
    private readonly hasher: IPasswordHasher,
    private readonly tokens: ITokens,
  ) {}

  /** A token for the account; an unknown email and a wrong password get the same refusal. */
  async signIn({ email, password }: { email: string; password: string }): Promise<IResult<{ token: string }>> {
    const validEmail = Email.create(email);
    const account = validEmail.isSuccess() ? await this.accounts.findByEmail(validEmail.data) : null;
    if (!account || !(await this.hasher.matches(password, account.passwordHash))) {
      return Result.fail(new InvalidCredentials());
    }
    return Result.ok({ token: this.tokens.issue(account._id.value) });
  }

  /** Who a bearer token says is calling: a signed-in user, or nobody. */
  callerOf(token: string): { subjectId: string; role: Role } | null {
    const accountId = this.tokens.accountOf(token);
    return accountId ? { subjectId: accountId, role: Role.USER } : null;
  }
}
