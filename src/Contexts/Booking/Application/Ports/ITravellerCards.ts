/**
 * Whether a traveller verified a card at the provider, never charged: a free stay needs one (the free-hosting storm). Booking owns the
 * question; the answer is read from Payments' read model through an adapter.
 */
export interface ITravellerCards {
  hasVerifiedCard(accountId: string): Promise<boolean>;
}
