import { IResult } from '@Architecture/Domain';

import { MonthlyDonation } from '@Contexts/Sustainability/Domain/MonthlyDonation/MonthlyDonation';

/** Loads and saves monthly donations. It never hands out an identity; a monthly donation's id is born when it is pledged. */
export interface IMonthlyDonationRepository {
  findById(id: string): Promise<MonthlyDonation | null>;
  /** Saves the monthly donation at the version it was read at; one changed since is a ConcurrencyConflict. */
  save(monthlyDonation: MonthlyDonation): Promise<IResult<undefined>>;
}
