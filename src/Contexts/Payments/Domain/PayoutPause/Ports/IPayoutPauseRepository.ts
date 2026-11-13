import { IResult } from '@Architecture/Domain';

import { PayoutPause } from '@Contexts/Payments/Domain/PayoutPause/PayoutPause';

/**
 * The pause in storage: one fact for every server on the database, read as the aggregate it is and saved at the version it was read at
 * (CONC-OPTIMISTIC). `current` answers a pause that never was while nothing was stored.
 */
export interface IPayoutPauseRepository {
  current(): Promise<PayoutPause>;
  save(pause: PayoutPause): Promise<IResult<undefined>>;
}
