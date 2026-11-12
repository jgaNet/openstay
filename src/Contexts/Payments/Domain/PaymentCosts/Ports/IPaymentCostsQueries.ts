import { ProviderLine } from '@Contexts/Payments/Domain/PaymentCosts/PaymentCostsReadModels';

/**
 * The facts a month's payment costs are made of (feature 83), read at OpenStay's clock: the payments through the provider that succeeded
 * from `from` up to `to` (written as the moments are), by kind, and the bookings declared paid directly in the same window. Reads only.
 */
export interface IPaymentCostsQueries {
  providerLinesBetween(from: string, to: string): Promise<ProviderLine[]>;
  directBetween(from: string, to: string): Promise<{ payments: number; amount: number }>;
}
