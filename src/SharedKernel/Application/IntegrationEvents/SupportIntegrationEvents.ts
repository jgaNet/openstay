import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * A claim was decided for the traveller with an amount, as Support says it to Payments (request 72, ADR 75). `claimId` is the id of the
 * claim decided, the thing the announcement is about: Payments keeps the refund it makes under that id, and the claim answers it back by
 * it. `bookingId` is the booking whose payment is refunded. `amount` is the amount decided, in cents, 1 or more; Payments refunds what is
 * still refundable of what was paid if that is less, and nothing when it is not paid through the provider. `by` is the administrator who
 * decided, `note` is the decision's note (the refund's reason) and `at` is when the decision was taken, in ISO 8601. It is published only
 * for a decision for the traveller that has an amount. Delivery is at least once: Payments refunds once per claim, however often it hears it.
 */
export interface ClaimRefundDecidedPayload {
  claimId: string;
  bookingId: string;
  amount: number;
  by: string;
  note: string;
  at: string;
}

export class ClaimRefundDecidedIntegrationEvent extends IntegrationEvent<ClaimRefundDecidedPayload> {}

/**
 * A claim was opened on a booking, by its traveller or its host side (feature arrival-held-payout): Payments holds the payout of the
 * booking's card payment until the claim is decided (ADR 118). `claimId` is the claim's id, the thing announced.
 */
export interface ClaimOpenedPayload {
  claimId: string;
  bookingId: string;
  openedBy: 'traveller' | 'host';
  at: string;
  /**
   * `damage` for a host's damage claim against an event venue's deposit, which Payments keeps held until the claim is decided instead of
   * holding the payout (the event-venues storm); `stay`, or absent, for a claim on a stay.
   */
  kind?: 'stay' | 'damage';
}

/**
 * A claim was decided by an administrator, whatever the outcome (feature arrival-held-payout): Payments lifts the hold the claim put on
 * the booking's payout (ADR 118). A refund the decision owes is said apart, as ClaimRefundDecided.
 */
export interface ClaimDecidedPayload {
  claimId: string;
  bookingId: string;
  outcome: 'traveller' | 'host' | 'rejected';
  at: string;
}

export class ClaimOpenedIntegrationEvent extends IntegrationEvent<ClaimOpenedPayload> {}

export class ClaimDecidedIntegrationEvent extends IntegrationEvent<ClaimDecidedPayload> {}
