import { IDonationPayments } from '@Contexts/Sustainability/Application/Ports/IDonationPayments';
import { DonationPaymentView } from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentReadModels';
import { DonationSubscriptionView } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscriptionReadModels';

/** What Payments' read model answers this adapter with: the donation's payment, and whether a provider is configured. */
export interface DonationPaymentQueries {
  findByDonation(donationId: string): Promise<DonationPaymentView | null>;
  findByMonthlyDonation(monthlyDonationId: string): Promise<DonationSubscriptionView | null>;
  providerAvailable(): Promise<boolean>;
}

/**
 * Answers Sustainability's `IDonationPayments` from Payments' read model (feature 80): Payments owns the provider and the payment, and
 * Sustainability reads only the provider's page and whether a provider is there, as Support reads Payments' refund (ADR 75).
 */
export class PaymentsDonationPayments implements IDonationPayments {
  constructor(private readonly payments: DonationPaymentQueries) {}

  providerAvailable(): Promise<boolean> {
    return this.payments.providerAvailable();
  }

  async payUrlOf(donationId: string): Promise<string | null> {
    const payment = await this.payments.findByDonation(donationId);
    return payment ? payment.payUrl : null;
  }

  async payUrlOfMonthly(monthlyDonationId: string): Promise<string | null> {
    const subscription = await this.payments.findByMonthlyDonation(monthlyDonationId);
    return subscription ? subscription.payUrl : null;
  }
}
