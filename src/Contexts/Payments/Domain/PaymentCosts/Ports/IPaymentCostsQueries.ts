import { ProviderLine } from '@Contexts/Payments/Domain/PaymentCosts/PaymentCostsReadModels';

/**
 * The facts a month's payment costs are made of (feature 83), read at Port Ouvert's clock: the payments through the provider that succeeded
 * from `from` up to `to` (written as the moments are), by kind, and the bookings declared paid directly in the same window. Reads only.
 */
export interface IPaymentCostsQueries {
  /** The provider's payments of one currency only (ADR 86). */
  providerLinesBetween(from: string, to: string, currency: string): Promise<ProviderLine[]>;
  /** The bookings of one currency declared paid directly (ADR 86). */
  directBetween(from: string, to: string, currency: string): Promise<{ payments: number; amount: number }>;
}
