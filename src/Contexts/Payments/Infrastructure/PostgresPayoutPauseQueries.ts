import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PayoutStatusView } from '@Contexts/Payments/Domain/PayoutPause/PayoutPauseReadModels';
import { IPayoutPauseQueries } from '@Contexts/Payments/Domain/PayoutPause/Ports/IPayoutPauseQueries';

import { PAYOUT_PAUSE_SCHEMA } from './PayoutPauseSchema';

/** Whether payouts are paused, read from the database every server shares. */
export class PostgresPayoutPauseQueries implements IPayoutPauseQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payouts', PAYOUT_PAUSE_SCHEMA);
  }

  async status(): Promise<PayoutStatusView> {
    const row = await this.database.get<{ paused: number; since: string | null; reason: string | null }>(
      'SELECT paused, since, reason FROM payout_pause WHERE singleton = 1',
    );
    if (!row || row.paused !== 1) return { paused: false, since: null, reason: null };
    return { paused: true, since: row.since, reason: row.reason };
  }
}
