import { IResult } from '@Architecture/Domain';

import { Donation } from '@Contexts/Sustainability/Domain/Donation/Donation';

/** Loads and saves donations. It never hands out an identity; a donation's id is born when it is pledged. */
export interface IDonationRepository {
  findById(id: string): Promise<Donation | null>;
  /** Saves the donation at the version it was read at; a donation changed since is a ConcurrencyConflict. */
  save(donation: Donation): Promise<IResult<undefined>>;
}
