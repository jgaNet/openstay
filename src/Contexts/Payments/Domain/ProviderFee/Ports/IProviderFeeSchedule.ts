import { IResult } from '@Architecture/Domain';

/**
 * The fee the payment provider's published schedule gives a payment (feature 90, ADR 89): asked of the provider each time, never kept.
 * Pricing reads it through its own port, answered by an adapter over this one.
 */
export interface IProviderFeeSchedule {
  /**
   * The fee, in the minor unit of `currency`, the provider charges a payment of `amount`. A failed Result is the provider not
   * answering (`PaymentProviderUnavailable`), or there being none (`PaymentProviderNotConfigured`).
   */
  feeOn(amount: number, currency: string): Promise<IResult<number>>;
}
