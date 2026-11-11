import { DomainEvent } from '@Architecture/Domain';

import { ReportKind } from './DTOs';

/** A report was opened, for the administrators: on a message, on a published review, or on a listing. */
export class ReportMadeEvent extends DomainEvent<{
  reportId: string;
  kind: ReportKind;
  reporterId: string;
}> {}

/** Reports were dismissed: the report asked for and every open report of its subject, closed the same way with the same note. */
export class ReportDismissedEvent extends DomainEvent<{
  reportIds: string[];
  kind: ReportKind;
  subjectId: string;
  closedBy: string;
  note: string;
  at: string;
}> {}

/** Reports were upheld: the report asked for and every open report of its subject, closed the same way with the same note. */
export class ReportUpheldEvent extends DomainEvent<{
  reportId: string;
  reportIds: string[];
  kind: ReportKind;
  subjectId: string;
  closedBy: string;
  note: string;
  at: string;
}> {}
