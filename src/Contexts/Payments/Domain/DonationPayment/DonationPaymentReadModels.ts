/**
 * What Payments answers Sustainability's port `DonationPayments` with (feature 80): the payment of one donation, as the provider's page
 * is known. `payUrl` is `null` until the provider has answered the request for the payment; the donor pays at it.
 */
export type DonationPaymentStatus = 'requested' | 'started' | 'paid' | 'failed';

export interface DonationPaymentView {
  /** The donation's id, as Sustainability born it (the id of `DonationPledged`). */
  donationId: string;
  /** The provider's page to pay on, as the provider gave it; `null` until the provider answered. */
  payUrl: string | null;
  status: DonationPaymentStatus;
}
