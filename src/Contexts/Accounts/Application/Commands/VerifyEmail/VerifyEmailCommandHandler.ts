import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { Exception, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { WrongEmailCode } from '@Contexts/Accounts/Domain/Account/EmailVerificationExceptions';

import { VerifyEmailCommandEvent } from './VerifyEmailCommandEvent';

/**
 * A wrong code, given back once it is saved: the account's count of wrong codes (and the spending of the code at the fifth) is
 * kept, and the refusal is what the operation ends in. Carried as the result of `execute()` only until `handle()` marks it.
 */
class KeptWrongCode {
  constructor(readonly refusal: Exception) {}
}

/**
 * The caller gives back the code sent to its email (request 76). The right code, still valid, verifies the email and spends the code.
 * A wrong code is refused, and counts: five of them spend the code, and an expired code, a spent one, or none asked for is refused.
 * The aggregate decides all of it, at the time the clock gives. A refusal rolls a transaction back, so a wrong code is saved first
 * and refused after: see `handle()`.
 */
export class VerifyEmailCommandHandler extends CommandHandler<VerifyEmailCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly clock: () => Date,
  ) {
    super();
  }

  async execute({ payload }: VerifyEmailCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const verified = account.verifyEmail({ code: payload.code, at: this.clock() });
    if (verified.isFailure() && !(verified.error instanceof WrongEmailCode)) return verified;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    if (verified.isFailure()) return Result.ok(new KeptWrongCode(verified.error));
    this.publishDomainEvents(account, context);
    return Result.ok();
  }

  /**
   * The base handler marks the operation from the result of `execute()`, and a wrong code's count was committed with it: so a
   * kept wrong code marks the operation as refused, which is what a refused command is (ERROR, the wrong code's name).
   */
  async handle(operation: IOperation<VerifyEmailCommandEvent>): Promise<IOperation<VerifyEmailCommandEvent>> {
    const handled = await super.handle(operation);
    const kept = handled.result?.isSuccess() ? handled.result.data : undefined;
    if (kept instanceof KeptWrongCode) return operation.failed(kept.refusal);
    return handled;
  }
}
