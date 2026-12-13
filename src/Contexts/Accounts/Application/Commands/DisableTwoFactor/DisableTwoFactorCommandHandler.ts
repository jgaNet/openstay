import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { ITwoFactorCodes } from '@Contexts/Accounts/Application/Ports/ITwoFactorCodes';
import { stepAt } from '@Contexts/Accounts/Domain/Account/TwoFactor';

import { DisableTwoFactorCommandEvent } from './DisableTwoFactorCommandEvent';

/**
 * The signed-in account turns two-factor sign-in off (request 77) with a code of a step later than the last one used, or an unused
 * recovery code. Its recovery codes are spent with it. The codes follow the machine's clock; what is recorded is on Port Ouvert's.
 */
export class DisableTwoFactorCommandHandler extends CommandHandler<DisableTwoFactorCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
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
      code: payload.code,
      recoveryCode: payload.recoveryCode,
      at: this.clock(),
      currentStep: stepAt(this.machineClock()),
      codeAt: (secret, step) => this.codes.codeAt(secret, step),
    });
    if (disabled.isFailure()) return disabled;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
