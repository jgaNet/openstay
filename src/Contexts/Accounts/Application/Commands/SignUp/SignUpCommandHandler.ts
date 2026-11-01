import { IResult, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';

import { Password } from '@Contexts/Accounts/Domain/Account/Password';
import { AccountRegistration } from '@Contexts/Accounts/Domain/Account/AccountRegistration';
import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { SignUpCommandEvent } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';

/**
 * Anyone may sign up: no `requireSignedIn`. The caller follows the operation by the id the 202
 * gave them, and reads the new account's id as its result.
 */
export class SignUpCommandHandler extends CommandHandler<SignUpCommandEvent> {
  constructor(
    private readonly accounts: IAccountRepository,
    private readonly hasher: IPasswordHasher,
  ) {
    super();
  }

  async execute({ payload }: SignUpCommandEvent, context: ExecutionContext): Promise<IResult<string>> {
    const password = Password.create(payload.password);
    if (password.isFailure()) return password;

    const account = await new AccountRegistration(this.accounts).register({
      email: payload.email,
      roles: payload.roles,
      passwordHash: await this.hasher.hash(password.data),
    });
    if (account.isFailure()) return account;

    const saved = await this.accounts.save(account.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account.data, context);
    return Result.ok(account.data._id.value);
  }
}
