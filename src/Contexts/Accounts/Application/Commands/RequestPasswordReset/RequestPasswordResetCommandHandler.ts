import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IPasswordResetTokens } from '@Contexts/Accounts/Application/Ports/IPasswordResetTokens';

import { RequestPasswordResetCommandEvent } from './RequestPasswordResetCommandEvent';

/**
 * Someone asks for a new password for the account of an email (ADR 128). The token is proposed by the port, and kept by the
 * aggregate with the time it stops being valid, `validForSeconds` from the clock's now; Notifications sends the link, from the
 * event. The answer is the same, `{}`, whether the email has an account or not, the account is closed or suspended, or a link was
 * asked for less than a minute ago: asking says nothing of any account. Only a malformed email is refused.
 */
export class RequestPasswordResetCommandHandler extends CommandHandler<RequestPasswordResetCommandEvent> {
  /** Anyone may ask: the person who forgot their password cannot sign in (ADR 128). */
  static readonly anonymous = true;

  constructor(
    private readonly accounts: IAccounts,
    private readonly tokens: IPasswordResetTokens,
    private readonly clock: () => Date,
    private readonly validForSeconds: number,
  ) {
    super();
  }

  async execute({ payload }: RequestPasswordResetCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const email = Email.create(payload.email);
    if (email.isFailure()) return email;

    const account = await this.accounts.findByEmail(email.data);
    if (!account || account.isClosed || account.isSuspended) return Result.ok({});

    const requested = account.requestPasswordReset({
      token: this.tokens.propose(),
      at: this.clock(),
      validForSeconds: this.validForSeconds,
    });
    if (requested.isFailure()) return requested;
    if (requested.data === null) return Result.ok({});

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({});
  }
}
