import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * What an upheld report is about, as Moderation says it: a message of a conversation, a published review, or a listing. The kind is
 * Moderation's word for the subject; each consumer reads it in its own words (ADR 67).
 */
export type UpheldSubjectKind = 'message' | 'review' | 'listing';

/**
 * An administrator upheld a report, as Moderation says it to the other contexts (ADR 67). It is published once per decision, not once
 * per report: `subjectId` is the id of the thing upheld (the listing, the published review or the message), the thing it announces, and
 * a consumer names what it changes by that id, never by one of its own. `kind` says which of the three it is. `reportIds` are the ids
 * of every report the decision closed, the one asked for and each open report of the same subject, and `closedBy` is the administrator
 * who decided. A consumer must tolerate the same fact twice (at-least-once delivery) and changes nothing a second time.
 */
export interface ReportUpheldPayload {
  kind: UpheldSubjectKind;
  subjectId: string;
  reportIds: string[];
  closedBy: string;
}

export class ReportUpheldIntegrationEvent extends IntegrationEvent<ReportUpheldPayload> {}
