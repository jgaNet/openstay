import { IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { AuditEntry } from '@Contexts/Backoffice/Domain/AuditEntry/AuditEntry';
import { IAuditEntryRepository } from '@Contexts/Backoffice/Domain/AuditEntry/Ports/IAuditEntryRepository';

import { BACKOFFICE_SCHEMA } from './BackofficeSchema';

/** The audit entries in the database: inserted once, with the decision's transaction, and never updated. */
export class PostgresAuditEntries implements IAuditEntryRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('backoffice', BACKOFFICE_SCHEMA);
  }

  async save(entry: AuditEntry): Promise<IResult<undefined>> {
    const s = entry.toSnapshot();
    try {
      await this.database.run(
        'INSERT INTO audit_entries (id, at, admin_id, action, subject_id, note) VALUES (?, ?, ?, ?, ?, ?)',
        s.id,
        s.at,
        s.adminId,
        s.action,
        s.subjectId,
        s.note,
      );
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
