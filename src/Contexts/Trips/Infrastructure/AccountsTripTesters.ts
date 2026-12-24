import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { ITripTesters } from '@Contexts/Trips/Application/Ports/ITripTesters';

/** Answers whether an account is a test account from Accounts' read model, which keeps the mark (ADR 212, ADR 230). */
export class AccountsTripTesters implements ITripTesters {
  constructor(private readonly accounts: IAccountQueries) {}

  isTester(accountId: string): Promise<boolean> {
    return this.accounts.isTester(accountId);
  }
}
