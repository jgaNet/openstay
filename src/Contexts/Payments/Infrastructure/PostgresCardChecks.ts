import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { CardCheck, CardCheckSnapshot } from '@Contexts/Payments/Domain/CardCheck/CardCheck';
import { CardCheckStatus, CardCheckView } from '@Contexts/Payments/Domain/CardCheck/CardCheckReadModels';
import { ICardCheckQueries } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckQueries';
import { ICardCheckRepository } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckRepository';

/**
 * One row a traveller's card check (the free-hosting storm). `account_id` is unique: an account has one check, and storage refuses a
 * second one as well. Nothing here is money: a card check takes and holds none.
 */
export const CARD_CHECKS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS card_checks (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    provider_id TEXT NOT NULL,
    check_url TEXT,
    verified_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS card_checks_by_provider ON card_checks (provider_id);
`;

type CardCheckRow = {
  id: string;
  account_id: string;
  status: CardCheckStatus;
  attempt: number;
  provider_id: string;
  check_url: string | null;
  verified_at: string | null;
  version: number;
};

function snapshotOf(row: CardCheckRow): CardCheckSnapshot {
  return {
    id: row.id,
    accountId: row.account_id,
    status: row.status,
    attempt: row.attempt,
    providerId: row.provider_id,
    checkUrl: row.check_url,
    verifiedAt: row.verified_at,
    version: row.version,
  };
}

/**
 * The travellers' card checks in the database. A new one is written at version 0 and stored at 1; each change after that is stored
 * at the version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class PostgresCardChecks implements ICardCheckRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', CARD_CHECKS_SCHEMA);
  }

  async findByAccount(accountId: string): Promise<CardCheck | null> {
    const row = await this.database.get<CardCheckRow>('SELECT * FROM card_checks WHERE account_id = ?', accountId);
    return row ? CardCheck.fromSnapshot(snapshotOf(row)) : null;
  }

  async findByProviderId(providerId: string): Promise<CardCheck | null> {
    const row = await this.database.get<CardCheckRow>('SELECT * FROM card_checks WHERE provider_id = ?', providerId);
    return row ? CardCheck.fromSnapshot(snapshotOf(row)) : null;
  }

  async save(check: CardCheck): Promise<IResult<undefined>> {
    const s = check.toSnapshot();
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              `INSERT INTO card_checks (id, account_id, status, attempt, provider_id, check_url, verified_at, version)
               VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
              s.id,
              s.accountId,
              s.status,
              s.attempt,
              s.providerId,
              s.checkUrl,
              s.verifiedAt,
            )
          : await this.database.run(
              `UPDATE card_checks
               SET status = ?, attempt = ?, provider_id = ?, check_url = ?, verified_at = ?, version = ?
               WHERE id = ? AND version = ?`,
              s.status,
              s.attempt,
              s.providerId,
              s.checkUrl,
              s.verifiedAt,
              s.version + 1,
              s.id,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'The card check changed since it was read', {
            accountId: s.accountId,
          }),
        );
      }
      return Result.ok(undefined);
    } catch (error) {
      return Result.fail(error);
    }
  }
}

/** The travellers' card checks as the read side answers them (the free-hosting storm). */
export class PostgresCardCheckQueries implements ICardCheckQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', CARD_CHECKS_SCHEMA);
  }

  async findByAccount(accountId: string): Promise<CardCheckView | null> {
    const row = await this.database.get<CardCheckRow>('SELECT * FROM card_checks WHERE account_id = ?', accountId);
    return row ? { status: row.status, checkUrl: row.check_url, verifiedAt: row.verified_at } : null;
  }
}
