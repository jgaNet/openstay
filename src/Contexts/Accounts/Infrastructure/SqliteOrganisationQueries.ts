import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { OrganisationRecord } from '@Contexts/Accounts/Domain/Organisation/OrganisationReadModels';

type Row = { id: string; name: string; owner_id: string };

/** The organisations' read models, read from the table the aggregates are saved to. Created by SqliteOrganisations. */
export class SqliteOrganisationQueries implements IOrganisationQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findRecord(id: string): Promise<OrganisationRecord | null> {
    const row = this.database.connection
      .prepare('SELECT id, name, owner_id FROM organisations WHERE id = ?')
      .get(id) as Row | undefined;
    return row ? toRecord(row) : null;
  }

  async findRecordsOwnedBy(ownerId: string): Promise<OrganisationRecord[]> {
    const rows = this.database.connection
      .prepare('SELECT id, name, owner_id FROM organisations WHERE owner_id = ? ORDER BY seq DESC')
      .all(ownerId) as Row[];
    return rows.map(toRecord);
  }
}

function toRecord(row: Row): OrganisationRecord {
  return { id: row.id, name: row.name, ownerId: row.owner_id };
}
