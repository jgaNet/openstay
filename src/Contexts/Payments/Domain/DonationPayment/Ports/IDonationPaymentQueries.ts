import { DonationPaymentView } from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentReadModels';

/** The donation payments the read side answers with; `null` when no payment was opened for the donation. */
export interface IDonationPaymentQueries {
  findByDonation(donationId: string): Promise<DonationPaymentView | null>;
}
