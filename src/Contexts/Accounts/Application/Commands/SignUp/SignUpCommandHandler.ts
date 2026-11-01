import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account';
import { AccountRoles } from '@Contexts/Accounts/Domain/AccountRoles';
import { EmailAlreadyUsed } from '@Contexts/Accounts/Domain/AccountExceptions';
import { Password } from '@Contexts/Accounts/Domain/Password';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { SignUpCommandEvent } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';

/** Creates an account, once per email whatever its case, and answers the new account's id. */
export class SignUpCommandHandler extends CommandHandler<SignUpCommandEvent> {
  constructor(
    private accounts: IAccounts,
    private hasher: IPasswordHasher,
  ) {
    super();
  }

  async execute({ payload }: SignUpCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const email = Email.create(payload.email);
    if (email.isFailure()) return email;

    const password = Password.create(payload.password);
    if (password.isFailure()) return password;

    const roles = AccountRoles.create(payload.roles);
    if (roles.isFailure()) return roles;

    if (await this.accounts.findByEmail(email.data)) {
      return Result.fail(new EmailAlreadyUsed({ email: email.data.value }));
    }

    const account = Account.create({
      email: email.data,
      passwordHash: this.hasher.hash(password.data.value),
      roles: roles.data,
    });
    if (account.isFailure()) return account;

    await this.accounts.save(account.data);
    this.publishDomainEvents(account.data, context);

    return Result.ok(account.data._id.value);
  }
}
