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

/** An appeal as an administrator reads it (ADR 154): its reason and when, and how, by whom and when it was answered. */
export interface AppealReadModel {
  status: 'open' | 'confirmed' | 'reversed';
  reason: string;
  madeAt: string;
  note: string | null;
  answeredBy: string | null;
  answeredAt: string | null;
}

/**
 * A report as an administrator reads it: open, or closed with its note, who closed it and when; and the appeal made on it, if
 * any (ADR 154).
 */
export interface ReportReadModel extends ReportQueueItem {
  status: 'open' | 'dismissed' | 'upheld';
  note: string | null;
  closedBy: string | null;
  closedAt: string | null;
  appeal: AppealReadModel | null;
}

/**
 * An appeal waiting for an answer, as the administrators list it beside the open reports (ADR 154): the report it was made on, what it is
 * about, whose it is, the reason, and the decision it contests — its note, who took it and when. Another administrator than `decidedBy`
 * answers it.
 */
export interface AppealQueueItem {
  reportId: string;
  kind: ReportKind;
  subjectId: string;
  ownerId: string;
  reason: string;
  madeAt: string;
  decisionNote: string;
  decidedBy: string;
  decidedAt: string;
}

/** A report as an administrator decides on it (ADR 117): the digest an approval of a dismissal or an upholding binds. */
export type WithReportDigest<T> = T & { digest: string };
