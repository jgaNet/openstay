import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * A donation was pledged in Sustainability (feature 80): Payments opens a payment of its own for it, asked of the provider once, with
 * `donation:<donationId>` as its reference. `donationId` is the id the donation was born with in Sustainability: the thing this event
 * announces, and the id Payments answers back by. `amount` is the amount given, in cents, at least 100. `at` is when the donation was
 * pledged, in ISO 8601, on Port Ouvert's clock. A donation is never a booking's money: Payments keeps it apart from every booking's payment.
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

/**
 * An account pledged to give Port Ouvert an amount every month (ADR 139): Payments opens a subscription of its own for it, asked of the
 * provider once, with `monthly-donation:<monthlyDonationId>` as its reference. `monthlyDonationId` is the id the pledge was born with in
 * Sustainability: the thing this event announces, and the id Payments answers back by. `amount` is in cents, at least 100. `at` is when
 * it was pledged, in ISO 8601, on Port Ouvert's clock. Delivery is at least once: the provider is asked once per pledge.
 */
export interface MonthlyDonationPledgedPayload {
  monthlyDonationId: string;
  /** The account that pledged, the donor. */
  accountId: string;
  amount: number;
  at: string;
}

export class MonthlyDonationPledgedIntegrationEvent extends IntegrationEvent<MonthlyDonationPledgedPayload> {}

/**
 * A donor stopped their monthly donation (ADR 139): Payments ends the subscription at the provider, with no month taken after the one
 * already paid. `at` is when it was stopped, on Port Ouvert's clock.
 */
export interface MonthlyDonationStoppedPayload {
  monthlyDonationId: string;
  accountId: string;
  at: string;
}

export class MonthlyDonationStoppedIntegrationEvent extends IntegrationEvent<MonthlyDonationStoppedPayload> {}

/**
 * A donor changed the amount of their monthly donation (ADR 139): Payments asks the provider to take `amount`, in cents, from the next
 * month on. `at` is when it was changed, on Port Ouvert's clock.
 */
export interface MonthlyDonationAmountChangedPayload {
  monthlyDonationId: string;
  accountId: string;
  amount: number;
  at: string;
}

export class MonthlyDonationAmountChangedIntegrationEvent extends IntegrationEvent<MonthlyDonationAmountChangedPayload> {}

/**
 * A monthly donation lapsed, since the provider could not take a month and gave up (ADR 139): its donor did not ask for it to end, and
 * Notifications owes them one notice under `monthlyDonationId`. `amount` is the monthly amount, in cents, that is no longer taken; `at`
 * is when Sustainability learned of it, on Port Ouvert's clock.
 */
export interface MonthlyDonationInterruptedPayload {
  monthlyDonationId: string;
  /** The donor, who is told. */
  accountId: string;
  amount: number;
  at: string;
}

export class MonthlyDonationInterruptedIntegrationEvent extends IntegrationEvent<MonthlyDonationInterruptedPayload> {}
