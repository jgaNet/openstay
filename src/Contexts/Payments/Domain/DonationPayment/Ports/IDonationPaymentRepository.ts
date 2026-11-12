import { IResult } from '@Architecture/Domain';

import { DonationPayment } from '@Contexts/Payments/Domain/DonationPayment/DonationPayment';

/**
 * The donations' payments as aggregates, loaded and saved whole. `findByDonation` answers the one fact about the collection the rule of
 * one payment per donation needs; `findByProviderPaymentId` finds the payment a provider's webhook is about.
 */
export interface IDonationPaymentRepository {
  findByDonation(donationId: string): Promise<DonationPayment | null>;
  findByProviderPaymentId(providerPaymentId: string): Promise<DonationPayment | null>;
  save(payment: DonationPayment): Promise<IResult<undefined>>;
}
