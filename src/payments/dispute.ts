/**
 * A dispute of a payment: the traveller's bank took the money back, and the provider says how it ended. `open` while the
 * provider has not closed it, then `won` or `lost`, both final. `amount` is the disputed amount in cents, as the provider
 * gave it; `closedAt` is the time the provider said it closed, as its webhook was handled.
 */
export interface Dispute {
  readonly id: string;
  readonly paymentId: string;
  readonly bookingId: string;
  readonly amount: number;
  readonly status: 'open' | 'won' | 'lost';
  readonly createdAt: string;
  readonly closedAt?: string;
}
