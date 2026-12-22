import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Approval, ApprovalSnapshot } from '@Contexts/Accounts/Domain/Approval/Approval';
import { IApprovals } from '@Contexts/Accounts/Application/Ports/IApprovals';

/**
 * One row per approval; `seq` is the order they were requested in. `arguments` and `result` are JSON; `error_name` and
 * `error_status` the rule that refused the operation, while the approval stands failed. An approval stored before ADR 119 that was
 * used ran its operation: `executed_at` is its `used_at`, set once, when the column is added.
 */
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
  ALTER TABLE approvals ADD COLUMN IF NOT EXISTS arguments TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE approvals ADD COLUMN IF NOT EXISTS failed_at TEXT;
  ALTER TABLE approvals ADD COLUMN IF NOT EXISTS refused_at TEXT;
  ALTER TABLE approvals ADD COLUMN IF NOT EXISTS result TEXT;
  ALTER TABLE approvals ADD COLUMN IF NOT EXISTS error_name TEXT;
  ALTER TABLE approvals ADD COLUMN IF NOT EXISTS error_status INTEGER;
  CREATE INDEX IF NOT EXISTS approvals_by_account ON approvals (account_id, seq);
`;

/** What changed the approvals table once (ADR 209): an approval used before `executed_at` was kept was executed when it was used. */
export const APPROVALS_MIGRATIONS: [id: string, sql: string][] = [
  [
    '2026-12-07-approvals-executed-at',
    `
  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'approvals' AND column_name = 'executed_at'
    ) THEN
      ALTER TABLE approvals ADD COLUMN executed_at TEXT;
      UPDATE approvals SET executed_at = used_at WHERE used_at IS NOT NULL;
    END IF;
  END $$;
`,
  ],
];

export type ApprovalRow = {
  id: string;
  account_id: string;
  operation: string;
  intention_id: string;
  digest: string;
  client_id: string | null;
  client_name: string | null;
  arguments: string | null;
  requested_at: string;
  expires_at: string;
  granted_at: string | null;
  used_at: string | null;
  executed_at: string | null;
  failed_at: string | null;
  refused_at: string | null;
  result: string | null;
  error_name: string | null;
  error_status: number | null;
  version: number;
};

const COLUMNS =
  'id, account_id, operation, intention_id, digest, client_id, client_name, arguments, requested_at, expires_at, granted_at, ' +
  'used_at, executed_at, failed_at, refused_at, result, error_name, error_status, version';

/**
 * The approvals in the database. The version is the optimistic-concurrency check (ADR 8): an approval read at version n is stored
 * at n + 1 only if its row is still at n, and otherwise the save is a conflict — which is what makes a use the one use.
 */
export class PostgresApprovals implements IApprovals {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', APPROVALS_SCHEMA);
    for (const [id, sql] of APPROVALS_MIGRATIONS) database.migration(id, 'accounts', sql);
  }

  async findById(id: string): Promise<Approval | null> {
    const row = await this.database.get<ApprovalRow>(`SELECT ${COLUMNS} FROM approvals WHERE id = ?`, id);
    return row ? Approval.fromSnapshot(toSnapshot(row)) : null;
  }

  async findStalled(usedBefore: Date, limit: number): Promise<Approval[]> {
    const rows = await this.database.all<ApprovalRow>(
      `SELECT ${COLUMNS} FROM approvals WHERE used_at IS NOT NULL AND used_at < ? AND executed_at IS NULL AND refused_at IS NULL ` +
        'ORDER BY used_at LIMIT ?',
      usedBefore.toISOString(),
      limit,
    );
    return rows.map(row => Approval.fromSnapshot(toSnapshot(row)));
  }

  async save(approval: Approval): Promise<IResult<undefined>> {
    const snapshot = approval.toSnapshot();

    if (approval.version === 0) {
      await this.database.run(
        `INSERT INTO approvals (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        snapshot.id,
        snapshot.accountId,
        snapshot.operation,
        snapshot.intentionId,
        snapshot.digest,
        snapshot.clientId,
        snapshot.clientName,
        JSON.stringify(snapshot.arguments),
        snapshot.requestedAt,
        snapshot.expiresAt,
        snapshot.grantedAt,
        snapshot.usedAt,
        snapshot.executedAt,
        snapshot.failedAt,
        snapshot.refusedAt,
        snapshot.result === null ? null : JSON.stringify(snapshot.result),
        snapshot.error?.name ?? null,
        snapshot.error?.status ?? null,
        1,
      );
      return Result.ok();
    }

    const changes = await this.database.run(
      'UPDATE approvals SET granted_at = ?, used_at = ?, executed_at = ?, failed_at = ?, refused_at = ?, result = ?, ' +
        'error_name = ?, error_status = ?, version = ? WHERE id = ? AND version = ?',
      snapshot.grantedAt,
      snapshot.usedAt,
      snapshot.executedAt,
      snapshot.failedAt,
      snapshot.refusedAt,
      snapshot.result === null ? null : JSON.stringify(snapshot.result),
      snapshot.error?.name ?? null,
      snapshot.error?.status ?? null,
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
    arguments: row.arguments ? (JSON.parse(row.arguments) as Record<string, unknown>) : {},
    clientId: row.client_id ?? null,
    clientName: row.client_name ?? null,
    requestedAt: row.requested_at,
    expiresAt: row.expires_at,
    grantedAt: row.granted_at,
    usedAt: row.used_at,
    executedAt: row.executed_at ?? null,
    failedAt: row.failed_at ?? null,
    refusedAt: row.refused_at ?? null,
    result: row.result === null || row.result === undefined ? null : (JSON.parse(row.result) as unknown),
    error: row.error_name ? { name: row.error_name, status: row.error_status ?? 422 } : null,
    version: row.version,
  };
}
