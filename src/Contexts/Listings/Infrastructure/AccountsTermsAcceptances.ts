import { Clock } from '@SharedKernel/Application/Clock';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { ITermsAcceptances } from '@Contexts/Listings/Application/Ports/ITermsAcceptances';
import { TermsStanding } from '@Contexts/Listings/Domain/Listing/AcceptedTerms';

/**
 * Answers Listings' TermsAcceptances port from Accounts' read model (ADR 96): the terms in force now, on the one clock, and what the account
 * accepted. A version to come accepted in advance stands for the one in force until then (terms, article 4.2), so it is answered as
 * that one.
 */
export class AccountsTermsAcceptances implements ITermsAcceptances {
  constructor(
    private readonly accounts: IAccountQueries,
    private readonly clock: Clock,
  ) {}

  async of(accountId: string): Promise<TermsStanding> {
    const { current, accepted, coversCurrent } = await this.accounts.findTermsAcceptance(accountId, this.clock());
    return { current, accepted: coversCurrent ? current : accepted };
  }
}
