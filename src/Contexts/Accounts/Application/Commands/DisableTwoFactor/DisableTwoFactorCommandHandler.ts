import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';
import { KeptRefusal, refusedOnceKept } from '@Contexts/Accounts/Application/KeptRefusal';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { ITwoFactorCodes } from '@Contexts/Accounts/Application/Ports/ITwoFactorCodes';
import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { stepAt } from '@Contexts/Accounts/Domain/Account/TwoFactor';

import { DisableTwoFactorCommandEvent } from './DisableTwoFactorCommandEvent';

/** What turning it off answers: the account and the epoch its sessions are at now, for the transport to issue the new token. */
export interface TwoFactorTurnedOff {
  accountId: string;
  sessionEpoch: number;
}

/**
 * The signed-in account turns two-factor sign-in off (request 77) with its password, checked here against the hash, and a code of a
 * step later than the last one used or an unused recovery code (ADR 155). A wrong proof is counted by the aggregate and saved before
 * it is answered (see `handle()`); five within a quarter of an hour refuse every proof. Its recovery codes are spent with it, and
 * every session ends. The codes follow the machine's clock; what is recorded is on Akoste's.
 */
export class DisableTwoFactorCommandHandler extends CommandHandler<DisableTwoFactorCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly hasher: IPasswordHasher,
    private readonly codes: ITwoFactorCodes,
    private readonly clock: () => Date,
    private readonly machineClock: () => Date,
  ) {
    super();
  }

  async execute({ payload }: DisableTwoFactorCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const disabled = account.disableTwoFactor({
      passwordMatches: await this.hasher.verify(payload.password, account.passwordHash),
      code: payload.code,
      recoveryCode: payload.recoveryCode,
      at: this.clock(),
      currentStep: stepAt(this.machineClock()),
      codeAt: (secret, step) => this.codes.codeAt(secret, step),
    });
    if (disabled.isFailure() && !Account.isCountedProof(disabled.error)) return disabled;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;
    if (disabled.isFailure()) return Result.ok(new KeptRefusal(disabled.error));

    this.publishDomainEvents(account, context);
    const answer: TwoFactorTurnedOff = { accountId: account._id.value, sessionEpoch: account.sessionEpoch };
    return Result.ok(answer);
  }

  /** A counted wrong proof was saved with the account: the operation is refused by its rule all the same. */
  async handle(operation: IOperation<DisableTwoFactorCommandEvent>): Promise<IOperation<DisableTwoFactorCommandEvent>> {
    return refusedOnceKept(operation, await super.handle(operation));
  }
}
