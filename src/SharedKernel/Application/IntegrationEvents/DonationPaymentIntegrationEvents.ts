import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * A donation was paid at the provider (feature 80). `donationId` is the id the donation was born with in Sustainability: the thing this
 * event announces. `fee` is the provider's fee, which Sustainability shows once paid; a donation is never a booking's money.
 */
export interface DonationPaidPayload {
  donationId: string;
  /** The donated amount, in cents. */
  amount: number;
  /** The provider's fee, in cents; 0 when the provider gave none. */
  fee: number;
}

/** Published by Payments once the provider says a donation's payment succeeded; Sustainability makes it `paid`, and `paid` is final. */
export class DonationPaidIntegrationEvent extends IntegrationEvent<DonationPaidPayload> {}

/** A donation's payment failed at the provider: the donor may give again, with a new donation (feature 80). */
export interface DonationFailedPayload {
  donationId: string;
  /** The provider's reason, as it gave it, or `unknown`. */
  reason: string;
}

/** Published by Payments once the provider says a donation's payment failed; Sustainability makes it `failed`. */
export class DonationFailedIntegrationEvent extends IntegrationEvent<DonationFailedPayload> {}
