import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { AuditEntryReadModel } from '@Contexts/Backoffice/Domain/AuditEntry/ReadModels';
import { IAuditEntryQueries } from '@Contexts/Backoffice/Domain/AuditEntry/Ports/IAuditEntryQueries';

import { BACKOFFICE_SCHEMA } from './BackofficeSchema';

type Row = {
  id: string;
  at: string;
  admin_id: string;
  action: string;
  subject_id: string;
  note: string | null;
};

/** What the administrators read of the audit log: the entries of one subject, the oldest first. */
export class PostgresAuditEntryQueries implements IAuditEntryQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('backoffice', BACKOFFICE_SCHEMA);
  }

  async ofSubject(subjectId: string): Promise<AuditEntryReadModel[]> {
    const rows = await this.database.all<Row>(
      'SELECT id, at, admin_id, action, subject_id, note FROM audit_entries WHERE subject_id = ? ORDER BY at, seq',
      subjectId,
    );
    return rows.map(row => ({
      id: row.id,
      at: row.at,
      adminId: row.admin_id,
      action: row.action,
      subjectId: row.subject_id,
      note: row.note,
    }));
  }
}
