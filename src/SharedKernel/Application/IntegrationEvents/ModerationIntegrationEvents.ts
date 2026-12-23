import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * What an upheld report is about, as Moderation says it: a message of a conversation, a published review, a listing, or the photo
 * of a traveller's passport (ADR 145). The kind is Moderation's word for the subject; each consumer reads it in its own words
 * (ADR 67).
 */
export type UpheldSubjectKind = 'message' | 'review' | 'listing' | 'passport-photo';

/**
 * An administrator upheld a report, as Moderation says it to the other contexts (ADR 67). It is published once per subject per decision,
 * not once per report: `subjectId` is the id of the thing upheld (the listing, the published review, the message or the passport photo), the thing it
 * announces, and `kind` says which of the four it is. A consumer names what it changes by `subjectId`, never by an id of its own.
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

/**
 * An upheld decision was reversed on appeal, as Moderation says it to the other contexts (ADR 154): each gives back what it took away
 * for `reportId`'s decision — Listings lifts the suspension by moderation, Reviews shows the review again, Messaging shows the message
 * again; a passport photo was deleted and is not given back. `subjectId` is the id of the thing, the one ReportUpheld named, and
 * `kind` which of the four it is. A consumer must tolerate the same fact twice and changes nothing a second time.
 */
export interface ReportReversedPayload {
  reportId: string;
  kind: UpheldSubjectKind;
  subjectId: string;
}

export class ReportReversedIntegrationEvent extends IntegrationEvent<ReportReversedPayload> {}

/**
 * How a decision on a report ended, as Moderation tells it to the people it concerns (ADR 154): `upheld` or `dismissed` when the reports
 * of the subject are closed, `appeal-confirmed` or `appeal-reversed` when an appeal of an upheld decision is answered.
 */
export type ModerationOutcome = 'upheld' | 'dismissed' | 'appeal-confirmed' | 'appeal-reversed';

/**
 * A decision on a report, said to the people it concerns (ADR 154, DSA art. 16, 17 and 20). `reportId` is the report the decision was
 * asked for (or the appeal made on), the thing it announces; `kind` and `subjectId` what it is about. `ownerId` is the account the
 * subject belongs to, or null when Moderation does not know it (a case kept before ADR 154); `reporterIds` are the accounts whose reports
 * the decision closed, each once. `note` is the administrator's note — the statement of reasons for the owner, never for a reporter.
 * `at` is when it was decided and `appealUntil` the last instant the owner may appeal an upheld decision, null otherwise, both in ISO
 * 8601. Published once per decision; a consumer must tolerate the same fact twice.
 */
export interface ModerationDecidedPayload {
  reportId: string;
  kind: UpheldSubjectKind;
  subjectId: string;
  outcome: ModerationOutcome;
  ownerId: string | null;
  reporterIds: string[];
  note: string;
  at: string;
  appealUntil: string | null;
}

export class ModerationDecidedIntegrationEvent extends IntegrationEvent<ModerationDecidedPayload> {}

/**
 * What an administrator decided, as the deciding context says it to the audit log. Every context that takes an
 * administrator's decision publishes this one payload, and Backoffice writes one audit entry per announcement. `subjectId` is the id of
 * the thing decided about (the reported message, review or listing, the listing, the account); a decision that closes several reports of
 * one subject is one announcement. `note` is the note the administrator gave, or null for a decision that takes none. `at` is when the
 * decision was taken, in ISO 8601. Delivery is at least once: the consumer keeps one entry per decision through its inbox.
 */
export type AdministratorAction =
  | 'report-dismissed'
  | 'report-upheld'
  | 'appeal-confirmed'
  | 'appeal-reversed'
  | 'listing-reinstated'
  | 'listing-verified'
  | 'listing-verification-refused'
  | 'setting-proposal-accepted'
  | 'setting-proposal-merged'
  | 'setting-proposal-refused'
  | 'account-suspended'
  | 'account-reinstated'
  | 'claim-decided'
  | 'city-registration-set'
  | 'running-costs-set'
  | 'rates-set'
  | 'fee-pass-through-set'
  | 'city-tourist-tax-set'
  | 'city-night-cap-set'
  | 'terms-published'
  | 'payouts-paused'
  | 'payouts-resumed'
  | 'provider-request-released'
  | 'acting-started'
  | 'acting-ended'
  | 'accounts-messaged'
  | 'feature-reserved'
  | 'feature-beneficiary-added'
  | 'feature-beneficiary-removed'
  | 'feature-reservation-extended'
  | 'feature-opened';

export interface AdministratorDecidedPayload {
  action: AdministratorAction;
  subjectId: string;
  adminId: string;
  note: string | null;
  at: string;
}

export class AdministratorDecidedIntegrationEvent extends IntegrationEvent<AdministratorDecidedPayload> {}
