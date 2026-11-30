import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { AgentAccess, AgentAccessSnapshot } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccess';
import { IAgentAccesses } from '@Contexts/Accounts/Application/Ports/IAgentAccesses';

/**
 * One row per (account, client) pair, revoked ones kept with the time they were revoked, which is what the transport reads a
 * pair's standing from on every call (ADR 104). The scopes are a JSON list; `seq` is the order the accesses were made in.
 */
export const AGENT_ACCESSES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS agent_accesses (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    client_name TEXT,
    scopes TEXT NOT NULL,
    granted_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL,
    revoked_at TEXT,
    version INTEGER NOT NULL,
    UNIQUE (account_id, client_id)
  );
`;

type Row = {
  id: string;
  account_id: string;
  client_id: string;
  client_name: string | null;
  scopes: string;
  granted_at: string;
  last_used_at: string;
  revoked_at: string | null;
  version: number;
};

const COLUMNS = 'id, account_id, client_id, client_name, scopes, granted_at, last_used_at, revoked_at, version';

/**
 * The delegations in the database. The version is the optimistic-concurrency check (ADR 8): an access read at version n is
 * stored at n + 1 only if its row is still at n, and otherwise the save is a conflict.
 */
export class PostgresAgentAccesses implements IAgentAccesses {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', AGENT_ACCESSES_SCHEMA);
  }

  async findById(id: string): Promise<AgentAccess | null> {
    const row = await this.database.get<Row>(`SELECT ${COLUMNS} FROM agent_accesses WHERE id = ?`, id);
    return row ? AgentAccess.fromSnapshot(toSnapshot(row)) : null;
  }

  async findByPair(accountId: string, clientId: string): Promise<AgentAccess | null> {
    const row = await this.database.get<Row>(
      `SELECT ${COLUMNS} FROM agent_accesses WHERE account_id = ? AND client_id = ?`,
      accountId,
      clientId,
    );
    return row ? AgentAccess.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(access: AgentAccess): Promise<IResult<undefined>> {
    const snapshot = access.toSnapshot();

    if (access.version === 0) {
      await this.database.run(
        `INSERT INTO agent_accesses (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        snapshot.id,
        snapshot.accountId,
        snapshot.clientId,
        snapshot.clientName,
        JSON.stringify(snapshot.scopes),
        snapshot.grantedAt,
        snapshot.lastUsedAt,
        snapshot.revokedAt,
        1,
      );
      return Result.ok();
    }

    const changes = await this.database.run(
      'UPDATE agent_accesses SET client_name = ?, scopes = ?, last_used_at = ?, revoked_at = ?, version = ? WHERE id = ? AND version = ?',
      snapshot.clientName,
      JSON.stringify(snapshot.scopes),
      snapshot.lastUsedAt,
      snapshot.revokedAt,
      access.version + 1,
      snapshot.id,
      access.version,
    );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Accounts', 'The access changed since it was read', { id: snapshot.id }),
      );
    }
    return Result.ok();
  }
}

function toSnapshot(row: Row): AgentAccessSnapshot {
  return {
    id: row.id,
    accountId: row.account_id,
    clientId: row.client_id,
    clientName: row.client_name,
    scopes: JSON.parse(row.scopes) as string[],
    grantedAt: row.granted_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
    version: row.version,
  };
}
