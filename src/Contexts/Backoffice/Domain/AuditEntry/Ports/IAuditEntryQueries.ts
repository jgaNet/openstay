import { AuditEntryReadModel } from '@Contexts/Backoffice/Domain/AuditEntry/ReadModels';

/** What an administrator reads of the audit log: the entries about one subject, the oldest first. */
export interface IAuditEntryQueries {
  ofSubject(subjectId: string): Promise<AuditEntryReadModel[]>;
}
