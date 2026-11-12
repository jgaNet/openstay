import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IEmailVerificationCodes } from '@Contexts/Accounts/Application/Ports/IEmailVerificationCodes';

import { RequestEmailVerificationCommandEvent } from './RequestEmailVerificationCommandEvent';

/**
 * The caller asks for a code to verify its email (request 76). The code is proposed by the port, and kept by the aggregate with the
 * time it stops being valid, which is `validForSeconds` from the clock's now. A new request replaces the code before it. The
 * account refuses a request once its email is verified, and a closed one. The notice is sent by Notifications, from the event.
 * The operation's result is `{ id }`, the id of the request: the notice carries the same id, so the request is found there too.
 */
export class RequestEmailVerificationCommandHandler extends CommandHandler<RequestEmailVerificationCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly codes: IEmailVerificationCodes,
    private readonly clock: () => Date,
    private readonly validForSeconds: number,
  ) {
    super();
  }

  async execute(_: RequestEmailVerificationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const requested = account.requestEmailVerification({
      code: this.codes.propose(),
      at: this.clock(),
      validForSeconds: this.validForSeconds,
    });
    if (requested.isFailure()) return requested;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok({ id: requested.data });
  }
}
