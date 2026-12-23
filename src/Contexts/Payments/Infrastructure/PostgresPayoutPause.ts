import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PayoutPause } from '@Contexts/Payments/Domain/PayoutPause/PayoutPause';
import { IPayoutPauseRepository } from '@Contexts/Payments/Domain/PayoutPause/Ports/IPayoutPauseRepository';

import { PAYOUT_PAUSE_SCHEMA } from './PayoutPauseSchema';

type PayoutPauseRow = { id: string; version: number; paused: number; since: string | null; reason: string | null };

/**
 * The pause in the database, read as the aggregate it is and saved at the version it was read at (CONC-OPTIMISTIC). The first save
 * inserts the row; a later one updates it only while the stored version is still the one read, so a second writer is refused with a
 * ConcurrencyConflict and re-decides from the first writer's state.
 */
/**
 * The pause is read by the payout sweep and written by the administrator under one lock (ADR 214, I5; ADR 217): a pause waits for the
 * sweep running to end, and a sweep that starts after it sees it.
 */
const PAUSE_LOCK = 'payout-pause';

export class PostgresPayoutPause implements IPayoutPauseRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payouts', PAYOUT_PAUSE_SCHEMA);
  }

  async current(): Promise<PayoutPause> {
    await this.database.lock(PAUSE_LOCK);
    const row = await this.database.get<PayoutPauseRow>(
      'SELECT id, version, paused, since, reason FROM payout_pause WHERE singleton = 1',
    );
    if (!row) return PayoutPause.initial();
    return PayoutPause.fromSnapshot({
      id: row.id,
      version: row.version,
      paused: row.paused === 1,
      since: row.since,
      reason: row.reason,
    });
  }

  async save(pause: PayoutPause): Promise<IResult<undefined>> {
    await this.database.lock(PAUSE_LOCK);
    const s = pause.toSnapshot();
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              'INSERT INTO payout_pause (singleton, id, version, paused, since, reason) VALUES (1, ?, 1, ?, ?, ?) ON CONFLICT (singleton) DO NOTHING',
              s.id,
              s.paused ? 1 : 0,
              s.since,
              s.reason,
            )
          : await this.database.run(
              'UPDATE payout_pause SET paused = ?, since = ?, reason = ?, version = ? WHERE singleton = 1 AND version = ?',
              s.paused ? 1 : 0,
              s.since,
              s.reason,
              s.version + 1,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'The payout pause changed since it was read', {}),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
