import { DonationPaymentView } from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentReadModels';

/** The donation payments the read side answers with; `null` when no payment was opened for the donation. */
export interface IDonationPaymentQueries {
  findByDonation(donationId: string): Promise<DonationPaymentView | null>;
  /** Whether the server has a payment provider. Without one a donation is refused (feature 80). */
  providerAvailable(): Promise<boolean>;
}
