import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { Password } from '@Contexts/Accounts/Domain/Account/Password';
import { InvalidPasswordResetLink } from '@Contexts/Accounts/Domain/Account/PasswordReset';

import { ResetPasswordCommandEvent } from './ResetPasswordCommandEvent';

/**
 * Sets the account's new password through the link it was sent (ADR 128). The password is held to the rule a sign-up holds it to
 * (PasswordTooShort, which spends nothing); the account decides on the link, and an account that does not exist answers as a
 * wrong link does (InvalidPasswordResetLink). Every session issued before is signed out, and Notifications tells the account.
 */
export class ResetPasswordCommandHandler extends CommandHandler<ResetPasswordCommandEvent> {
  /** Anyone may: the link is the proof, and the person who follows it is not signed in (ADR 128). */
  static readonly anonymous = true;

  constructor(
    private readonly accounts: IAccounts,
    private readonly hasher: IPasswordHasher,
    private readonly clock: () => Date,
  ) {
    super();
  }

  async execute({ payload }: ResetPasswordCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const password = Password.create(payload.password);
    if (password.isFailure()) return password;

    const account = await this.accounts.findById(payload.accountId);
    if (!account) return Result.fail(new InvalidPasswordResetLink());

    const reset = account.resetPassword({
      token: payload.token,
      passwordHash: await this.hasher.hash(password.data.value),
      at: this.clock(),
    });
    if (reset.isFailure()) return reset;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({});
  }
}
