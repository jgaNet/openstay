import { DomainEvent } from '@Architecture/Domain';

import { ReportKind } from './DTOs';

/** A report was opened, for the administrators: on a message, on a published review, or on a listing. */
export class ReportMadeEvent extends DomainEvent<{
  reportId: string;
  kind: ReportKind;
  reporterId: string;
}> {}

/**
 * Reports were dismissed: the report asked for and every open report of its subject, closed the same way with the same note.
 * `reportId` is the report the decision was asked for, `reporterIds` the accounts that made the reports it closed, and `ownerId` the
 * account the subject belongs to, if the case knows it (ADR 154).
 */
export class ReportDismissedEvent extends DomainEvent<{
  reportId: string;
  reportIds: string[];
  kind: ReportKind;
  subjectId: string;
  closedBy: string;
  note: string;
  at: string;
  ownerId: string | null;
  reporterIds: string[];
}> {}

/**
 * Reports were upheld: the report asked for and every open report of its subject, closed the same way with the same note.
 * `reporterIds` are the accounts that made the reports it closed, `ownerId` the account the subject belongs to, if the case knows
 * it, and `appealUntil` the last instant that account may appeal, or null when there is no owner to appeal (ADR 154).
 */
export class ReportUpheldEvent extends DomainEvent<{
  reportId: string;
  reportIds: string[];
  kind: ReportKind;
  subjectId: string;
  closedBy: string;
  note: string;
  at: string;
  ownerId: string | null;
  reporterIds: string[];
  appealUntil: string | null;
}> {}

/** The owner of an upheld subject appealed the decision, on the report it names, with a reason (ADR 154). */
export class ReportAppealedEvent extends DomainEvent<{
  reportId: string;
  kind: ReportKind;
  subjectId: string;
  ownerId: string;
  reason: string;
  at: string;
}> {}

/**
 * An administrator other than the one who decided answered an appeal (ADR 154): the decision stands. `reportId` is the report the
 * appeal was made on, `reporterIds` the accounts whose reports the decision closed, `note` the administrator's.
 */
export class AppealConfirmedEvent extends DomainEvent<{
  reportId: string;
  kind: ReportKind;
  subjectId: string;
  ownerId: string;
  reporterIds: string[];
  answeredBy: string;
  note: string;
  at: string;
}> {}

/** An administrator other than the one who decided answered an appeal: the decision is reversed, and the subject given back (ADR 154). */
export class AppealReversedEvent extends DomainEvent<{
  reportId: string;
  kind: ReportKind;
  subjectId: string;
  ownerId: string;
  reporterIds: string[];
  answeredBy: string;
  note: string;
  at: string;
}> {}
