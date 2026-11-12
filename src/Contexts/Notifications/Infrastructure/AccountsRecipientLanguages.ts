import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** What an account reads its notices in until it sets one: `en`, for every account (feature 86). */
const DEFAULT_LANGUAGE = 'en';

/**
 * Answers Notifications' IRecipientLanguages from Accounts' read model: the language the account reads its notices in (feature 86).
 * Accounts keeps the language; this is the only place it is asked here. An account Accounts does not know reads in the default,
 * which every account reads in until it sets one, so a notice about it is not held back and retried for ever.
 */
export class AccountsRecipientLanguages implements IRecipientLanguages {
  constructor(private readonly accounts: IAccountQueries) {}

  async languageOf(accountId: string): Promise<string> {
    return (await this.accounts.findLanguage(accountId)) ?? DEFAULT_LANGUAGE;
  }
}
