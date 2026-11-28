import { ReportKind } from './DTOs';

/** A report waiting in the queue, as an administrator lists it. */
export interface ReportQueueItem {
  id: string;
  kind: ReportKind;
  subjectId: string;
  reporterId: string;
  reason: string;
  details: string | null;
  createdAt: string;
}

/** A report as an administrator reads it: open, or closed with its note, who closed it and when. */
export interface ReportReadModel extends ReportQueueItem {
  status: 'open' | 'dismissed' | 'upheld';
  note: string | null;
  closedBy: string | null;
  closedAt: string | null;
}
