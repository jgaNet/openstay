/** A donation's status: `pending` until the provider says it is paid or failed; `paid` is final (request 80). */
export type DonationStatus = 'pending' | 'paid' | 'failed';

/** Every status a donation can have. */
export const DONATION_STATUSES: readonly DonationStatus[] = ['pending', 'paid', 'failed'];

/** A donation as it is kept, with the version it was read at. `fee` is 0 until it is paid. */
export interface DonationSnapshot {
  id: string;
  version: number;
  accountId: string;
  amount: number;
  bookingId: string | null;
  public: boolean;
  name: string | null;
  status: DonationStatus;
  fee: number;
  createdAt: string;
  /** When the provider said the donation was paid, by Port Ouvert's clock; null until then (request 81). */
  paidAt: string | null;
  /** The monthly donation this donation is one month of, or null for a donation given once (ADR 139). */
  monthlyDonationId: string | null;
}
