import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * The actions an administrator's decision can take, as the audit log names them (feature 67). Each context that takes such a decision
 * says its action in this list; a later feature adds its own action here, under the same rule.
 */
export type AdministratorAction =
  | 'report-dismissed'
  | 'report-upheld'
  | 'listing-reinstated'
  | 'account-suspended'
  | 'account-reinstated';

/**
 * An administrator decided something, as the context that took the decision says it to Backoffice, which keeps the audit log (feature 67).
 * One decision is one event, published in the same transaction as the state it changes (the outbox), so a refused decision says nothing.
 * `subjectId` is the id of the thing decided about (the listing, the account, the reported message, review or listing), the thing it
 * announces; `adminId` is the administrator who took the decision; `note` is what the administrator gave as the reason, or `null` for a
 * decision that takes none; `at` is when the decision was taken, as an ISO 8601 instant. A consumer must tolerate the same decision twice
 * (at-least-once delivery) and records it once.
 */
export interface AdministratorDecidedPayload {
  action: AdministratorAction;
  subjectId: string;
  adminId: string;
  note: string | null;
  at: string;
}

export class AdministratorDecidedIntegrationEvent extends IntegrationEvent<AdministratorDecidedPayload> {}
