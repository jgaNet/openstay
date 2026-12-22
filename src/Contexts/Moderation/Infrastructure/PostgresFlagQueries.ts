import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { FlagKind } from '@Contexts/Moderation/Domain/AccountWatch/DTOs';
import { IFlagQueries } from '@Contexts/Moderation/Domain/AccountWatch/Ports/IFlagQueries';
import { FlagReadModel } from '@Contexts/Moderation/Domain/AccountWatch/ReadModels';

import { MODERATION_MIGRATIONS, MODERATION_SCHEMA } from './ModerationSchema';

type Row = { id: string; account_id: string; kind: FlagKind; at: string };

/** What the administrators read of the flags, over the flags table (ADR 71). */
export class PostgresFlagQueries implements IFlagQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('moderation', MODERATION_SCHEMA);
    for (const [id, sql] of MODERATION_MIGRATIONS) database.migration(id, 'moderation', sql);
  }

  async listAll(): Promise<FlagReadModel[]> {
    const rows = await this.database.all<Row>(
      'SELECT id, account_id, kind, at FROM moderation_account_flags ORDER BY at DESC, seq DESC',
    );
    return rows.map(row => ({ id: row.id, accountId: row.account_id, kind: row.kind, at: row.at }));
  }
}
