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
