/**
 * What Sustainability asks of Payments about a donation's payment (request 80): whether a provider is configured, so that a donation is
 * refused without one, and the provider's page the donor pays at, of a donation or of a monthly donation's first month (ADR 139). Payments owns both; the adapter answers them from its read model.
 */
export interface IDonationPayments {
  providerAvailable(): Promise<boolean>;
  /** The provider's page for the donation, or null when the provider has not answered yet. */
  payUrlOf(donationId: string): Promise<string | null>;
  /** The provider's page where a monthly donation's first month is paid, or null when the provider has not answered yet (ADR 139). */
  payUrlOfMonthly(monthlyDonationId: string): Promise<string | null>;
}
