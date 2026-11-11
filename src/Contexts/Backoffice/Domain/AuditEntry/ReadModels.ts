/** An audit entry as an administrator reads it: the oldest first, about one subject. */
export interface AuditEntryReadModel {
  id: string;
  at: string;
  adminId: string;
  action: string;
  subjectId: string;
  note: string | null;
}
