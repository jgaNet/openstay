import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * What an upheld report is about, as Moderation says it: a message of a conversation, a published review, or a listing. The kind is
 * Moderation's word for the subject; each consumer reads it in its own words (ADR 67).
 */
export type UpheldSubjectKind = 'message' | 'review' | 'listing';

/**
 * An administrator upheld a report, as Moderation says it to the other contexts (ADR 67). It is published once per subject per decision,
 * not once per report: `subjectId` is the id of the thing upheld (the listing, the published review or the message), the thing it
 * announces, and `kind` says which of the three it is. A consumer names what it changes by `subjectId`, never by an id of its own.
 * `reportId` is the report the administrator upheld, the one the decision was asked for; every other open report of the subject was
 * closed with it. A consumer must tolerate the same fact twice (at-least-once delivery) and changes nothing a second time. Moderation
 * keeps no conversation for a message (ADR 66): a message's consumer finds the message's conversation in its own words, by `subjectId`.
 */
export interface ReportUpheldPayload {
  reportId: string;
  kind: UpheldSubjectKind;
  subjectId: string;
}

export class ReportUpheldIntegrationEvent extends IntegrationEvent<ReportUpheldPayload> {}
