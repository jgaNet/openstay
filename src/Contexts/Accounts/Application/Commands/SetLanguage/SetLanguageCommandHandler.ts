import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { AccountLanguage } from '@Contexts/Accounts/Domain/Account/AccountLanguage';

import { SetLanguageCommandEvent } from './SetLanguageCommandEvent';

/**
 * The signed-in account sets the language it reads its notices in (feature 86). Only the account itself may: the caller is the
 * account changed, and nobody else's. The value object refuses a malformed tag; the aggregate refuses a closed account. A notice
 * already owed keeps the language it was owed in: only the notices that arise afterwards read the new one.
 */
export class SetLanguageCommandHandler extends CommandHandler<SetLanguageCommandEvent> {
  constructor(private readonly accounts: IAccounts) {
    super();
  }

  async execute({ payload }: SetLanguageCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const language = AccountLanguage.create(payload.language);
    if (language.isFailure()) return language;

    const set = account.setLanguage({ language: language.data });
    if (set.isFailure()) return set;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
