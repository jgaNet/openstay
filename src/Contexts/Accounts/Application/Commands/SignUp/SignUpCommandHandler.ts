import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { AccountRegistration } from '@Contexts/Accounts/Domain/Account/AccountRegistration';
import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { Password } from '@Contexts/Accounts/Domain/Account/Password';
import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { SignUpCommandEvent } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';

/**
 * Anyone may sign up, so there is no caller to require. The values are checked in the order the
 * person would fix them (email, password, roles); the password is hashed before it is stored, and
 * the account's registration is recorded in the same transaction. Answers the new account's id.
 */
export class SignUpCommandHandler extends CommandHandler<SignUpCommandEvent> {
  constructor(
    private readonly accounts: IAccountRepository,
    private readonly hasher: IPasswordHasher,
  ) {
    super();
  }

  async execute(event: SignUpCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { email, password, roles } = event.payload;

    const validEmail = Email.create(email);
    if (validEmail.isFailure()) return validEmail;

    const validPassword = Password.create(password);
    if (validPassword.isFailure()) return validPassword;

    const validRoles = AccountRoles.create(roles);
    if (validRoles.isFailure()) return validRoles;

    const passwordHash = await this.hasher.hash(validPassword.data.value);

    const registration = await new AccountRegistration(this.accounts).register({
      email: validEmail.data,
      passwordHash,
      roles: validRoles.data,
    });
    if (registration.isFailure()) return registration;

    const account = registration.data;
    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({ id: account.id.value });
  }
}
