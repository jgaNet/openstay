import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';
import { KeptRefusal, refusedOnceKept } from '@Contexts/Accounts/Application/KeptRefusal';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { ITwoFactorCodes } from '@Contexts/Accounts/Application/Ports/ITwoFactorCodes';
import { ITwoFactorSecrets } from '@Contexts/Accounts/Application/Ports/ITwoFactorSecrets';
import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { stepAt } from '@Contexts/Accounts/Domain/Account/TwoFactor';

import { ConfirmTwoFactorCommandEvent } from './ConfirmTwoFactorCommandEvent';

/**
 * The signed-in account confirms its pending secret (request 77): a code of the current step, or of one around it, turns two-factor
 * sign-in on and is spent, and the account is answered its ten recovery codes, `{ recoveryCodes }`. The codes follow the machine's
 * clock (`machineClock`); what is recorded is on Akoste's (`clock`). A wrong code is refused and the secret stays pending; it is
 * counted with the account's other wrong proofs and saved before it is answered (ADR 155, see `handle()`). Once on, every session
 * ends: the answer carries the account and its new epoch, for the transport to issue the caller's new token.
 */
export class ConfirmTwoFactorCommandHandler extends CommandHandler<ConfirmTwoFactorCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly codes: ITwoFactorCodes,
    private readonly secrets: ITwoFactorSecrets,
    private readonly clock: () => Date,
    private readonly machineClock: () => Date,
  ) {
    super();
  }

  async execute({ payload }: ConfirmTwoFactorCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const confirmed = account.confirmTwoFactor({
      code: payload.code,
      at: this.clock(),
      currentStep: stepAt(this.machineClock()),
      recoveryCodes: this.secrets.recoveryCodes(),
      codeAt: (secret, step) => this.codes.codeAt(secret, step),
    });
    if (confirmed.isFailure() && !Account.isCountedProof(confirmed.error)) return confirmed;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;
    if (confirmed.isFailure()) return Result.ok(new KeptRefusal(confirmed.error));

    this.publishDomainEvents(account, context);
    return Result.ok({
      recoveryCodes: confirmed.data,
      accountId: account._id.value,
      sessionEpoch: account.sessionEpoch,
    });
  }

  /** A counted wrong code was saved with the account: the operation is refused by its rule all the same. */
  async handle(operation: IOperation<ConfirmTwoFactorCommandEvent>): Promise<IOperation<ConfirmTwoFactorCommandEvent>> {
    return refusedOnceKept(operation, await super.handle(operation));
  }
}
