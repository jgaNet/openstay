import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * A donation was pledged in Sustainability (feature 80): Payments opens a payment of its own for it, asked of the provider once, with
 * `donation:<donationId>` as its reference. `donationId` is the id the donation was born with in Sustainability: the thing this event
 * announces, and the id Payments answers back by. `amount` is the amount given, in cents, at least 100. `at` is when the donation was
 * pledged, in ISO 8601, on OpenStay's clock. A donation is never a booking's money: Payments keeps it apart from every booking's payment.
 * Delivery is at least once: Payments opens the provider's payment once per donation, however often it hears it.
 */
export interface DonationPledgedPayload {
  donationId: string;
  /** The account that gave, the donor. */
  accountId: string;
  /** The booking the donation was given beside, one of the donor's own, or null. It is never the booking's money. */
  bookingId: string | null;
  amount: number;
  at: string;
}

export class DonationPledgedIntegrationEvent extends IntegrationEvent<DonationPledgedPayload> {}
