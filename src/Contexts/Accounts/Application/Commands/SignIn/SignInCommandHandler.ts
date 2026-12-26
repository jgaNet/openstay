import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Exception, IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';
import { PasswordChangeRequired, TemporaryPasswordExpired } from '@Contexts/Accounts/Domain/Account/TemporaryPassword';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { ITwoFactorCodes } from '@Contexts/Accounts/Application/Ports/ITwoFactorCodes';
import { stepAt } from '@Contexts/Accounts/Domain/Account/TwoFactor';

import { SignInCommandEvent } from './SignInCommandEvent';

/** The one answer to a refused sign-in, the same whether the email is unknown, the password wrong, or the account suspended (request 66). */
export class SignInRefused extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'SignInRefused', message: 'The email or the password is wrong' });
  }
}

/**
 * Checks the credentials, and with two-factor sign-in on, the second proof (request 77), and answers the account the token is issued
 * to. An email no account has is checked against no hash, but the check still runs, so that the answer takes as long as a wrong
 * password does. The password is checked first, so a wrong one is `SignInRefused` whatever else is given.
 *
 * Accepting a code is a change of the account (its last step used), so the account is saved with its version check: two requests
 * with the same code race on the version, and the one that loses is re-run on what the other wrote, which refuses the code (request 77).
 * A sign-in with two-factor sign-in off changes nothing and saves nothing.
 */
export class SignInCommandHandler extends CommandHandler<SignInCommandEvent> {
  /** Anyone may sign in: there is nobody signed in yet (docs/adr/0053). */
  static readonly anonymous = true;

  constructor(
    private readonly accounts: IAccounts,
    private readonly hasher: IPasswordHasher,
    private readonly codes: ITwoFactorCodes,
    private readonly clock: () => Date,
    private readonly machineClock: () => Date,
  ) {
    super();
  }

  async execute({ payload }: SignInCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const parsed = Email.create(payload.email);
    const account = parsed.isSuccess() ? await this.accounts.findByEmail(parsed.data) : null;
    const matches = await this.hasher.verify(payload.password, account?.passwordHash ?? null);

    if (!account || account.isSuspended || !matches) return Result.fail(new SignInRefused());

    // A temporary password, given by an invitation, opens nothing but its own replacement (ADR 237).
    const state = account.passwordStateAt(this.clock());
    if (state === 'temporary') return Result.fail(new PasswordChangeRequired());
    if (state === 'expired') return Result.fail(new TemporaryPasswordExpired());

    if (account.twoFactorEnabled) {
      const proved = account.proveTwoFactor({
        code: payload.code,
        recoveryCode: payload.recoveryCode,
        at: this.clock(),
        currentStep: stepAt(this.machineClock()),
        codeAt: (secret, step) => this.codes.codeAt(secret, step),
      });
      if (proved.isFailure()) return proved;

      const saved = await this.accounts.save(account);
      if (saved.isFailure()) return saved;
      this.publishDomainEvents(account, context);
    }

    return Result.ok({ accountId: account._id.value, sessionEpoch: account.sessionEpoch });
  }
}
