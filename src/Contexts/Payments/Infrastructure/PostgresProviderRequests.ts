import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ProviderRequest, ProviderRequestOutcome } from '@Contexts/Payments/Domain/ProviderRequest/ProviderRequest';
import { ProviderRequestInFlightView } from '@Contexts/Payments/Domain/ProviderRequest/ProviderRequestReadModels';
import { IProviderRequestQueries } from '@Contexts/Payments/Domain/ProviderRequest/Ports/IProviderRequestQueries';
import { IProviderRequestRepository } from '@Contexts/Payments/Domain/ProviderRequest/Ports/IProviderRequestRepository';

import { ProviderRequestJournal } from './StripeApi';
import { CHECKOUT_EXPIRY, CheckoutExpiries } from './StripePaymentProvider';

/** How long after it was first sent a request with no certain answer may still be sent under its key: the provider keeps a key 24 hours. */
export const HOLD_AFTER_HOURS = 23;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS provider_requests (
    idempotency_key TEXT PRIMARY KEY,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    first_sent_at TIMESTAMPTZ,
    last_sent_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL,
    outcome TEXT NOT NULL,
    released_by TEXT,
    released_at TEXT,
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS provider_requests_uncertain ON provider_requests (first_sent_at)
    WHERE outcome IN ('sending', 'ambiguous', 'held');
  CREATE TABLE IF NOT EXISTS provider_checkout_expiries (
    idempotency_key TEXT PRIMARY KEY,
    expires_at BIGINT NOT NULL
  );
`;

/** The outcomes that leave unknown what the provider did under the key. */
const UNCERTAIN = "('sending', 'ambiguous', 'held')";
/** Whether the stored request is held: uncertain, and first sent before the provider may have forgotten its key. Its time is the database's. */
const HELD = `(provider_requests.outcome IN ${UNCERTAIN}
  AND provider_requests.first_sent_at < now() - make_interval(hours => ${HOLD_AFTER_HOURS}))`;

type Row = {
  idempotency_key: string;
  method: string;
  path: string;
  first_sent_at: Date;
  last_sent_at: Date;
  attempts: number;
  outcome: ProviderRequestOutcome;
  held: boolean;
  released_by: string | null;
  released_at: string | null;
  version: number;
};

/**
 * The journal of the requests sent to the payment provider under an idempotency key (ADR 206), in the Payments schema. Each send and
 * each answer is written on a connection of its own and committed at once (`autonomous()`), whatever the transaction around it does:
 * a request that reached the provider stays known even when the command that sent it rolls back. Its times are the database's, the
 * real time the provider counts its 24 hours in, not the application's clock, which a demo may move.
 */
export class PostgresProviderRequests
  implements ProviderRequestJournal, IProviderRequestRepository, IProviderRequestQueries, CheckoutExpiries
{
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', SCHEMA);
  }

  async sending(key: string, method: string, path: string): Promise<'send' | 'held'> {
    const [row] = await this.database.autonomous<{ outcome: string }>(
      `INSERT INTO provider_requests (idempotency_key, method, path, first_sent_at, last_sent_at, attempts, outcome)
       VALUES (?, ?, ?, now(), now(), 1, 'sending')
       ON CONFLICT (idempotency_key) DO UPDATE SET
         outcome = CASE WHEN ${HELD} THEN 'held' ELSE 'sending' END,
         attempts = provider_requests.attempts + CASE WHEN ${HELD} THEN 0 ELSE 1 END,
         last_sent_at = CASE WHEN ${HELD} THEN provider_requests.last_sent_at ELSE now() END,
         first_sent_at = COALESCE(provider_requests.first_sent_at, now()),
         version = provider_requests.version + 1
       RETURNING outcome`,
      key,
      method,
      path,
    );
    return row.outcome === 'held' ? 'held' : 'send';
  }

  /**
   * The expiry of the Checkout Session asked under `key` (ADR 199), kept beside the journal so that every copy of the API asks a key
   * again with the one it was first asked with (ADR 219). The first asking wins, in one statement, and is kept while its session is
   * open; one that expired is replaced. Written on a connection of its own, as the journal is: Stripe was asked, whatever the
   * transaction around it does.
   */
  async keep(key: string, now: Date): Promise<number> {
    const seconds = Math.floor(now.getTime() / 1000);
    const { ttlSeconds, keySeconds } = CHECKOUT_EXPIRY;
    await this.database.autonomous(
      'DELETE FROM provider_checkout_expiries WHERE expires_at - ? + ? <= ?',
      ttlSeconds,
      keySeconds,
      seconds,
    );
    const [row] = await this.database.autonomous<{ expires_at: string | number }>(
      `INSERT INTO provider_checkout_expiries (idempotency_key, expires_at) VALUES (?, ?)
       ON CONFLICT (idempotency_key) DO UPDATE SET expires_at = CASE
         WHEN provider_checkout_expiries.expires_at > ? THEN provider_checkout_expiries.expires_at ELSE excluded.expires_at END
       RETURNING expires_at`,
      key,
      seconds + ttlSeconds,
      seconds,
    );
    return Number(row.expires_at);
  }

  async answered(key: string, outcome: 'succeeded' | 'refused' | 'unreachable' | 'ambiguous'): Promise<void> {
    await this.database.autonomous(
      `UPDATE provider_requests SET outcome = ?, version = version + 1 WHERE idempotency_key = ? AND outcome = 'sending'`,
      outcome,
      key,
    );
  }

  async findByKey(key: string): Promise<ProviderRequest | null> {
    const row = await this.database.get<Row>(
      `SELECT *, ${HELD} AS held FROM provider_requests WHERE idempotency_key = ?`,
      key,
    );
    if (!row) return null;
    return ProviderRequest.fromSnapshot({
      key: row.idempotency_key,
      version: row.version,
      outcome: row.outcome,
      held: row.held,
      releasedBy: row.released_by,
      releasedAt: row.released_at,
    });
  }

  /** A release forgets when the request was first sent: its next send starts its 23 hours again, under the same key. */
  async save(request: ProviderRequest): Promise<IResult<undefined>> {
    const s = request.toSnapshot();
    try {
      const changed = await this.database.run(
        `UPDATE provider_requests SET outcome = ?, released_by = ?, released_at = ?, first_sent_at = NULL, version = ?
         WHERE idempotency_key = ? AND version = ?`,
        s.outcome,
        s.releasedBy,
        s.releasedAt,
        s.version + 1,
        s.key,
        s.version,
      );
      if (changed === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'The request to the provider changed since it was read', {
            key: s.key,
          }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  /** How many requests have no certain answer, and how many of them are held (ADR 211): what the operators watch, no key. */
  async counts(): Promise<{ uncertain: number; held: number }> {
    const row = await this.database.get<{ uncertain: number; held: number }>(
      `SELECT COUNT(*) AS uncertain, COUNT(*) FILTER (WHERE ${HELD}) AS held FROM provider_requests WHERE outcome IN ${UNCERTAIN}`,
    );
    return { uncertain: row?.uncertain ?? 0, held: row?.held ?? 0 };
  }

  async inFlight(limit: number): Promise<ProviderRequestInFlightView[]> {
    const rows = await this.database.all<Row>(
      `SELECT *, ${HELD} AS held FROM provider_requests WHERE outcome IN ${UNCERTAIN} ORDER BY first_sent_at LIMIT ?`,
      limit,
    );
    return rows.map(row => ({
      key: row.idempotency_key,
      method: row.method,
      path: row.path,
      firstSentAt: new Date(row.first_sent_at).toISOString(),
      lastSentAt: new Date(row.last_sent_at).toISOString(),
      attempts: row.attempts,
      outcome: row.held ? 'held' : (row.outcome as 'sending' | 'ambiguous' | 'held'),
      held: row.held,
    }));
  }
}
