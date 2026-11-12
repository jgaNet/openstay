import { DomainEvent } from '@Architecture/Domain';

/**
 * The donation's payment is under way at the provider: the donor may pay it at the page the provider named, and asking again gives
 * the same payment (feature 80).
 */
export class DonationPaymentStartedEvent extends DomainEvent<{
  donationPaymentId: string;
  donationId: string;
  providerPaymentId: string;
  amount: number;
}> {}

/** The provider says the donation's payment succeeded: the donation is paid, with the provider's fee (feature 80). */
export class DonationPaymentSucceededEvent extends DomainEvent<{
  donationPaymentId: string;
  donationId: string;
  amount: number;
  fee: number;
}> {}

/** The provider says the donation's payment failed: the donor may give again, with a new donation (feature 80). */
export class DonationPaymentFailedEvent extends DomainEvent<{
  donationPaymentId: string;
  donationId: string;
  reason: string;
}> {}
