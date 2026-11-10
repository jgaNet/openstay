/** A report as an administrator reads it. */
export interface ReportReadModel {
  id: string;
  messageId: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
  status: 'OPEN';
}
