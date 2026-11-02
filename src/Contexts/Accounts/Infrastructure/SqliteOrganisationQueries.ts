import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { MemberView, OrganisationRecord } from '@Contexts/Accounts/Domain/Organisation/OrganisationReadModels';
import { Permission } from '@Contexts/Accounts/Domain/Organisation/Permission';

type Row = { id: string; name: string; owner_id: string };
type MemberRow = { account_id: string; email: string; permission: string };

/**
 * The organisations' read models, read from the tables the aggregates are saved to. Created by SqliteOrganisations, and
 * the members are read with their emails from the accounts table, which SqliteAccounts keeps.
 */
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

  async findMembers(organisationId: string): Promise<MemberView[]> {
    const rows = this.database.connection
      .prepare(
        'SELECT m.account_id, a.email, m.permission FROM organisation_members m ' +
          'JOIN accounts a ON a.id = m.account_id WHERE m.organisation_id = ? ORDER BY m.seq',
      )
      .all(organisationId) as MemberRow[];
    return rows.map(row => ({ accountId: row.account_id, email: row.email, role: row.permission as Permission }));
  }

  async findPermission(organisationId: string, accountId: string): Promise<Permission | null> {
    const row = this.database.connection
      .prepare('SELECT permission FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
      .get(organisationId, accountId) as { permission: string } | undefined;
    return row ? (row.permission as Permission) : null;
  }

  async findIdsWhereMember(accountId: string): Promise<string[]> {
    const rows = this.database.connection
      .prepare(
        'SELECT o.id FROM organisation_members m JOIN organisations o ON o.id = m.organisation_id ' +
          'WHERE m.account_id = ? ORDER BY o.seq DESC',
      )
      .all(accountId) as { id: string }[];
    return rows.map(row => row.id);
  }
}

function toRecord(row: Row): OrganisationRecord {
  return { id: row.id, name: row.name, ownerId: row.owner_id };
}
