/** A report as an administrator reads it: of a message, or of a published review. */
export type ReportReadModel = {
  id: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
  status: 'OPEN';
} & (
  | { kind: 'message'; messageId: string }
  | { kind: 'review'; reviewId: string; reviewKind: 'stay' | 'guest'; bookingId: string }
);
