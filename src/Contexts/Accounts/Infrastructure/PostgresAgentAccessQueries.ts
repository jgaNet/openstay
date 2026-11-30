import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IAgentAccessQueries } from '@Contexts/Accounts/Domain/AgentAccess/Ports/IAgentAccessQueries';
import { AgentAccessStanding, AgentAccessView } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccessReadModels';

type Row = {
  id: string;
  client_id: string;
  client_name: string | null;
  scopes: string;
  granted_at: string;
  last_used_at: string;
  revoked_at: string | null;
};

/** The delegations' read models, read from the table PostgresAgentAccesses keeps. */
export class PostgresAgentAccessQueries implements IAgentAccessQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async standing(accountId: string, clientId: string): Promise<AgentAccessStanding> {
    const row = await this.database.get<{ revoked_at: string | null }>(
      'SELECT revoked_at FROM agent_accesses WHERE account_id = ? AND client_id = ?',
      accountId,
      clientId,
    );
    if (!row) return 'none';
    return row.revoked_at === null ? 'granted' : 'revoked';
  }

  async findViewsOf(accountId: string): Promise<AgentAccessView[]> {
    const rows = await this.database.all<Row>(
      'SELECT id, client_id, client_name, scopes, granted_at, last_used_at, revoked_at FROM agent_accesses WHERE account_id = ? ORDER BY last_used_at DESC, seq DESC',
      accountId,
    );
    return rows.map(row => ({
      id: row.id,
      clientId: row.client_id,
      clientName: row.client_name,
      scopes: JSON.parse(row.scopes) as string[],
      grantedAt: row.granted_at,
      lastUsedAt: row.last_used_at,
      status: row.revoked_at === null ? 'granted' : 'revoked',
    }));
  }
}
