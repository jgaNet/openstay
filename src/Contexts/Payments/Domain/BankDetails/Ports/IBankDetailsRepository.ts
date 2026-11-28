import { IResult } from '@Architecture/Domain';

import { BankDetails } from '@Contexts/Payments/Domain/BankDetails/BankDetails';

/** The bank details as aggregates. `findByHost` answers the one fact the rule of one set of details per host needs. */
export interface IBankDetailsRepository {
  findByHost(hostId: string): Promise<BankDetails | null>;
  save(details: BankDetails): Promise<IResult<undefined>>;
}
