/** How a payment through the provider was paid for: a booking's (its host bears the fee) or a donation's (Port Ouvert bears it). */
export type ProviderKind = 'booking' | 'donation';

/** What the provider took in a month for one kind of payment that succeeded in it. Amounts are in cents. */
export type ProviderLine = {
  kind: ProviderKind;
  payments: number;
  amount: number;
  fees: number;
  /** The part of `fees` that belongs to bookings with a card fee line, which the traveller bears (feature 90). */
  feesBorneByTraveller?: number;
};

/** The payments through the provider that succeeded in a month, with the fees the provider gave for them, and who bore them. */
export type ProviderCosts = {
  payments: number;
  amount: number;
  fees: number;
  boreByHost: number;
  boreByOpenStay: number;
  /** The fees of payments of bookings with a card fee line (feature 90); `boreByHost + boreByOpenStay + boreByTraveller = fees`. */
  boreByTraveller: number;
};

/** The bookings their host declared paid directly in a month: Port Ouvert sees no fee for money it never handled. */
export type DirectCosts = { payments: number; amount: number; fees: 0 };

/** A month's payment costs, as an administrator reads them (feature 83). */
export type PaymentCostsFigures = {
  month: string;
  /** The one currency the figures count, ISO 4217 (ADR 86). */
  currency?: string;
  provider: ProviderCosts;
  direct: DirectCosts;
};
