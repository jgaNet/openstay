import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { ITermsAcceptances } from '@Contexts/Booking/Application/Ports/ITermsAcceptances';
import { TermsStanding } from '@Contexts/Booking/Domain/Booking/BookingTerms';

/** Answers Booking's TermsAcceptances port from Accounts' read model: the terms in force and what the account accepted (ADR 96). */
export class AccountsTermsAcceptances implements ITermsAcceptances {
  constructor(private readonly accounts: IAccountQueries) {}

  of(accountId: string): Promise<TermsStanding> {
    return this.accounts.findTermsAcceptance(accountId);
  }
}
