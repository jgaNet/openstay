import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * What an upheld report is about, as Moderation says it: a message of a conversation, a published review, a listing, the photo
 * of a traveller's passport (ADR 145), or an experience of the catalogue (the experience-catalog storm). The kind is Moderation's
 * word for the subject; each consumer reads it in its own words (ADR 67).
 */
export type UpheldSubjectKind = 'message' | 'review' | 'listing' | 'passport-photo' | 'experience';

/**
 * An administrator upheld a report, as Moderation says it to the other contexts (ADR 67). It is published once per subject per decision,
 * not once per report: `subjectId` is the id of the thing upheld (the listing, the published review, the message, the passport photo or
 * the experience), the thing it announces, and `kind` says which of the five it is. A consumer names what it changes by `subjectId`,
 * never by an id of its own. `reportId` is the report the administrator upheld, the one the decision was asked for; every other open report of the subject was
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
 * What an administrator decided, as the deciding context says it to the audit log. Every context that takes an
 * administrator's decision publishes this one payload, and Backoffice writes one audit entry per announcement. `subjectId` is the id of
 * the thing decided about (the reported message, review or listing, the listing, the account); a decision that closes several reports of
 * one subject is one announcement. `note` is the note the administrator gave, or null for a decision that takes none. `at` is when the
 * decision was taken, in ISO 8601. Delivery is at least once: the consumer keeps one entry per decision through its inbox.
 */
export type AdministratorAction =
  | 'report-dismissed'
  | 'report-upheld'
  | 'listing-reinstated'
  | 'experience-reinstated'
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
  | 'acting-started'
  | 'acting-ended'
  | 'accounts-messaged';

export interface AdministratorDecidedPayload {
  action: AdministratorAction;
  subjectId: string;
  adminId: string;
  note: string | null;
  at: string;
}

export class AdministratorDecidedIntegrationEvent extends IntegrationEvent<AdministratorDecidedPayload> {}
