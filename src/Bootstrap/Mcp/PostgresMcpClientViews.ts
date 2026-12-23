import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { TRANSPORT_SCHEMA } from '@Bootstrap/Fastify/PostgresRateLimits';

import { McpClientViewsStore } from './AkosteMcpServer';

const MCP_CLIENT_VIEWS_DDL = `
  CREATE TABLE IF NOT EXISTS mcp_client_views (
    client_id TEXT PRIMARY KEY,
    renders BOOLEAN NOT NULL
  );
`;

/**
 * What each agent client said of the views at its last initialisation (ADR 217), by its OAuth client id, in the transport's schema:
 * read by every copy of the API (ADR 219). Written on a connection of its own, outside any transaction: it is not a business fact.
 */
export class PostgresMcpClientViews implements McpClientViewsStore {
  constructor(private readonly database: PostgresDatabase) {
    database.declare(TRANSPORT_SCHEMA, MCP_CLIENT_VIEWS_DDL);
  }

  async renders(clientId: string): Promise<boolean | undefined> {
    const row = await this.database.get<{ renders: boolean }>(
      'SELECT renders FROM mcp_client_views WHERE client_id = ?',
      clientId,
    );
    return row?.renders;
  }

  async remember(clientId: string, renders: boolean): Promise<void> {
    await this.database.autonomous(
      `INSERT INTO mcp_client_views (client_id, renders) VALUES (?, ?)
       ON CONFLICT (client_id) DO UPDATE SET renders = excluded.renders`,
      clientId,
      renders,
    );
  }
}
