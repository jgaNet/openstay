/**
 * Closes a report: the report asked for, and the note saying why. `approvalId` is the administrator's approval of this very decision
 * (ADR 100, ADR 117), which a channel that requires one sends and the handler uses once.
 */
export interface CloseReportPayload {
  reportId: string;
  note: string;
  approvalId?: string;
}
