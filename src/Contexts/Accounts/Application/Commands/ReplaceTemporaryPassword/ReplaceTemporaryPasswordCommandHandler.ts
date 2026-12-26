import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { SignInRefused } from '@Contexts/Accounts/Application/Commands/SignIn/SignInCommandHandler';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { Password } from '@Contexts/Accounts/Domain/Account/Password';

import { ReplaceTemporaryPasswordCommandEvent } from './ReplaceTemporaryPasswordCommandEvent';

/**
 * An invited account chooses its own password (ADR 237). The new password is held to the sign-up's rule (PasswordTooShort); the
 * temporary one is checked as a sign-in checks a password, against the hash, even for an email no account has, and a wrong one,
 * or an account that has its own password, is SignInRefused, as a sign-in answers. Past its seven days, TemporaryPasswordExpired.
 * The person then signs in with their own password.
 */
export class ReplaceTemporaryPasswordCommandHandler extends CommandHandler<ReplaceTemporaryPasswordCommandEvent> {
  /** Anyone may: the person invited is not signed in, and the temporary password is the proof (ADR 237). */
  static readonly anonymous = true;

  constructor(
    private readonly accounts: IAccounts,
    private readonly hasher: IPasswordHasher,
    private readonly clock: () => Date,
  ) {
    super();
  }

  async execute(
    { payload }: ReplaceTemporaryPasswordCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const password = Password.create(payload.password);
    if (password.isFailure()) return password;

    const parsed = Email.create(payload.email);
    const account = parsed.isSuccess() ? await this.accounts.findByEmail(parsed.data) : null;
    const matches = await this.hasher.verify(payload.temporaryPassword, account?.passwordHash ?? null);
    const at = this.clock();
    if (!account || account.isSuspended || !matches || account.passwordStateAt(at) === 'own') {
      return Result.fail(new SignInRefused());
    }

    const replaced = account.replaceTemporaryPassword({
      passwordHash: await this.hasher.hash(password.data.value),
      at,
    });
    if (replaced.isFailure()) return replaced;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({});
  }
}
