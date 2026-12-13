import { IResult } from '@Architecture/Domain';

/**
 * The fee the payment provider charges, as its published schedule gives it (feature 90, ADR 89): Payments knows the provider, and
 * Pricing asks in its own words through this port, answered by an adapter over Payments' port. Port Ouvert keeps no copy of the schedule.
 */
export interface IProviderFees {
  /**
   * The fee, in the minor unit of `currency`, the provider charges a payment of `amount`. A failed Result is the provider not
   * answering, or there being none (`PAYMENT_PROVIDER_URL` unset): it carries the provider's own refusal.
   */
  feeOn(amount: number, currency: string): Promise<IResult<number>>;
}
