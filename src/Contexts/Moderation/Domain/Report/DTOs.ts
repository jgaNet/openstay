/** What is reported: a message of a conversation, or a published review of a stay or of a guest. */
export type ReportSubject =
  | { kind: 'message'; messageId: string; conversationId: string; senderId: string }
  | { kind: 'review'; reviewId: string; reviewKind: 'stay' | 'guest'; bookingId: string; authorId: string };

/** The facts every report has, whatever it is about. */
export interface ReportFacts {
  reporterId: string;
  reason: string;
  reportedAt: string;
}

/** A report as it is kept: open until an administrator closes it (a later feature). */
export type ReportData = ReportFacts & ReportSubject & { status: 'OPEN' };

export type ReportSnapshot = ReportData & { id: string; version: number };

/** What the reporting side told of the report, read once at the edge of this context. `id` is the one it was born with. */
export type ReportInput = ReportFacts & ReportSubject & { id: string };
