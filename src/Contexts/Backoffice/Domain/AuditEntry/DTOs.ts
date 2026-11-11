/** What an administrator decided, as an entry of the audit log: the action, the subject it was about, and why (the note, `null` when the decision takes none). */
export interface AuditEntryInput {
  adminId: string;
  action: string;
  subjectId: string;
  note: string | null;
  at: string;
}

/** An audit entry as it is kept. An entry is never changed, so it keeps no version: it is written once. */
export interface AuditEntrySnapshot extends AuditEntryInput {
  id: string;
}
