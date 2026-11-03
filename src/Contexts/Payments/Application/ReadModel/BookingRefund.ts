/**
 * A refund as a booking's readers see it (ADR 36): `owed` until OpenStay has asked the provider, `pending` while the provider works
 * on it, and `refunded` once the provider says so. `by` is the account that refunded, and null for a refund OpenStay owes on its own.
 */
export interface BookingRefund {
  id: string;
  amount: number;
  reason: string;
  by: string | null;
  status: 'owed' | 'pending' | 'refunded';
  /** When the refund was owed, as an ISO time. */
  at: string;
}

/** The refunds of a booking, with who may read them: its traveller, and the listing's host or members, asked by the listing (ADR 36). */
export interface BookingRefunds {
  payerId: string;
  listingId: string | null;
  refunds: BookingRefund[];
}
