import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Approval, ApprovalSnapshot } from '@Contexts/Accounts/Domain/Approval/Approval';
import { IApprovals } from '@Contexts/Accounts/Application/Ports/IApprovals';

/** One row per approval; `seq` is the order they were requested in. */
export const APPROVALS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS approvals (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL,
    operation TEXT NOT NULL,
    intention_id TEXT NOT NULL,
    digest TEXT NOT NULL,
    requested_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    granted_at TEXT,
    used_at TEXT,
    version INTEGER NOT NULL
  );
  ALTER TABLE approvals ADD COLUMN IF NOT EXISTS client_id TEXT;
  ALTER TABLE approvals ADD COLUMN IF NOT EXISTS client_name TEXT;
  CREATE INDEX IF NOT EXISTS approvals_by_account ON approvals (account_id, seq);
`;

export type ApprovalRow = {
  id: string;
  account_id: string;
  operation: string;
  intention_id: string;
  digest: string;
  client_id: string | null;
  client_name: string | null;
  requested_at: string;
  expires_at: string;
  granted_at: string | null;
  used_at: string | null;
  version: number;
};

const COLUMNS =
  'id, account_id, operation, intention_id, digest, client_id, client_name, requested_at, expires_at, granted_at, used_at, version';

/**
 * The approvals in the database. The version is the optimistic-concurrency check (ADR 8): an approval read at version n is stored
 * at n + 1 only if its row is still at n, and otherwise the save is a conflict — which is what makes a use the one use.
 */
export class PostgresApprovals implements IApprovals {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', APPROVALS_SCHEMA);
  }

  async findById(id: string): Promise<Approval | null> {
    const row = await this.database.get<ApprovalRow>(`SELECT ${COLUMNS} FROM approvals WHERE id = ?`, id);
    return row ? Approval.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(approval: Approval): Promise<IResult<undefined>> {
    const snapshot = approval.toSnapshot();

    if (approval.version === 0) {
      await this.database.run(
        `INSERT INTO approvals (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        snapshot.id,
        snapshot.accountId,
        snapshot.operation,
        snapshot.intentionId,
        snapshot.digest,
        snapshot.clientId,
        snapshot.clientName,
        snapshot.requestedAt,
        snapshot.expiresAt,
        snapshot.grantedAt,
        snapshot.usedAt,
        1,
      );
      return Result.ok();
    }

    const changes = await this.database.run(
      'UPDATE approvals SET granted_at = ?, used_at = ?, version = ? WHERE id = ? AND version = ?',
      snapshot.grantedAt,
      snapshot.usedAt,
      approval.version + 1,
      snapshot.id,
      approval.version,
    );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Accounts', 'The approval changed since it was read', { id: snapshot.id }),
      );
    }
    return Result.ok();
  }
}

export function toSnapshot(row: ApprovalRow): ApprovalSnapshot {
  return {
    id: row.id,
    accountId: row.account_id,
    operation: row.operation,
    intentionId: row.intention_id,
    digest: row.digest,
    clientId: row.client_id ?? null,
    clientName: row.client_name ?? null,
    requestedAt: row.requested_at,
    expiresAt: row.expires_at,
    grantedAt: row.granted_at,
    usedAt: row.used_at,
    version: row.version,
  };
}
