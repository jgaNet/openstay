import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { DEFAULT_LANGUAGE, AccountLanguage } from '@Contexts/Accounts/Domain/Account/AccountLanguage';
import { AdministratorEmailReserved, EmailAlreadyUsed } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { Administrators } from '@Contexts/Accounts/Domain/Account/Administrators';
import { Password } from '@Contexts/Accounts/Domain/Account/Password';
import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';

import { SignUpCommandEvent } from './SignUpCommandEvent';

/**
 * Makes an account. Anyone may ask. The rules are the value objects' (the email's format, the
 * password's length, the roles) and the one fact of the collection, that no account uses the email
 * already, which the store answers. An administrator's address (ADMIN_EMAILS) is taken by nobody this way (ADR 155): an
 * administrator signs up before the address is listed. The answer is the new account's id.
 */
export class SignUpCommandHandler extends CommandHandler<SignUpCommandEvent> {
  /** Anyone may sign up: there is nobody signed in yet (docs/adr/0053). */
  static readonly anonymous = true;

  constructor(
    private readonly accounts: IAccounts,
    private readonly hasher: IPasswordHasher,
    private readonly administrators: Administrators,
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

    const language = AccountLanguage.create(payload.language ?? DEFAULT_LANGUAGE);
    if (language.isFailure()) return language;

    if (this.administrators.includes(email.data.value)) return Result.fail(new AdministratorEmailReserved());

    if (await this.accounts.findByEmail(email.data)) {
      return Result.fail(new EmailAlreadyUsed(email.data.value));
    }

    const account = Account.register({
      email: email.data,
      passwordHash: await this.hasher.hash(password.data.value),
      roles: roles.data,
      language: language.data,
    });

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok(account._id.value);
  }
}
