import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { MemberView, OrganisationRecord } from '@Contexts/Accounts/Domain/Organisation/OrganisationReadModels';
import { Permission } from '@Contexts/Accounts/Domain/Organisation/Permission';

type Row = { id: string; name: string; owner_id: string };
type MemberRow = { account_id: string; email: string; permission: string };

/**
 * The organisations' read models, read from the tables the aggregates are saved to. Created by PostgresOrganisations, and
 * the members are read with their emails from the accounts table, which PostgresAccounts keeps.
 */
export class PostgresOrganisationQueries implements IOrganisationQueries {
  constructor(private readonly database: PostgresDatabase) {}

  /**
   * Within a transaction, an organisation's owner and members are the reader's until the commit (ADR 217): who manages a listing, read
   * by a refund, a waiver or a move, holds until a member removed or added waits for it (ADR 214, I12). A screen's read takes none.
   */
  async findRecord(id: string): Promise<OrganisationRecord | null> {
    await this.database.lock(`organisation:${id}`);
    const row = await this.database.get<Row>('SELECT id, name, owner_id FROM organisations WHERE id = ?', id);
    return row ? toRecord(row) : null;
  }

  async findRecordsOwnedBy(ownerId: string): Promise<OrganisationRecord[]> {
    const rows = await this.database.all<Row>(
      'SELECT id, name, owner_id FROM organisations WHERE owner_id = ? ORDER BY seq DESC',
      ownerId,
    );
    return rows.map(toRecord);
  }

  async findMembers(organisationId: string): Promise<MemberView[]> {
    const rows = await this.database.all<MemberRow>(
      'SELECT m.account_id, a.email, m.permission FROM organisation_members m ' +
        'JOIN accounts a ON a.id = m.account_id WHERE m.organisation_id = ? AND a.email IS NOT NULL ORDER BY m.seq',
      organisationId,
    );
    return rows.map(row => ({ accountId: row.account_id, email: row.email, role: row.permission as Permission }));
  }

  async findPermission(organisationId: string, accountId: string): Promise<Permission | null> {
    await this.database.lock(`organisation:${organisationId}`);
    const row = await this.database.get<{ permission: string }>(
      'SELECT permission FROM organisation_members WHERE organisation_id = ? AND account_id = ?',
      organisationId,
      accountId,
    );
    return row ? (row.permission as Permission) : null;
  }

  async findIdsWhereMember(accountId: string): Promise<string[]> {
    const rows = await this.database.all<{ id: string }>(
      'SELECT o.id FROM organisation_members m JOIN organisations o ON o.id = m.organisation_id ' +
        'WHERE m.account_id = ? ORDER BY o.seq DESC',
      accountId,
    );
    return rows.map(row => row.id);
  }
}

function toRecord(row: Row): OrganisationRecord {
  return { id: row.id, name: row.name, ownerId: row.owner_id };
}
