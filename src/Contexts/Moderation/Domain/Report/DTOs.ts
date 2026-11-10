/** A report as it is kept: open until an administrator closes it (a later feature). */
export interface ReportSnapshot {
  id: string;
  messageId: string;
  conversationId: string;
  senderId: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
  status: 'OPEN';
  version: number;
}

/** What Messaging told of the report, read once at the edge of this context. */
export interface ReportInput {
  id: string;
  messageId: string;
  conversationId: string;
  senderId: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
}
