/**
 * A monthly donation's subscription at the provider (ADR 139): `requested` until the provider answered, `started` while its first month
 * waits on the provider's page, `active` once a month was taken; `cancelled` at its donor's word or `lapsed` when the provider gave up.
 */
export type DonationSubscriptionStatus = 'requested' | 'started' | 'active' | 'cancelled' | 'lapsed';

/** What Payments answers Sustainability's port `DonationPayments` with for a monthly donation: the page its first month is paid at. */
export interface DonationSubscriptionView {
  /** The monthly donation's id, as Sustainability born it. */
  monthlyDonationId: string;
  /** The provider's page to pay the first month on; `null` until the provider answered. */
  payUrl: string | null;
  status: DonationSubscriptionStatus;
}
