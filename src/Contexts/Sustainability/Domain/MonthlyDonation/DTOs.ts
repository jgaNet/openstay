/**
 * A monthly donation's status (ADR 139): `pending` until the provider takes a first month, then `active`; `stopped` by its donor,
 * `lapsed` when the provider gave up a pledge that ran, or `abandoned` when its first month was never paid, are ended, and final.
 */
export type MonthlyDonationStatus = 'pending' | 'active' | 'stopped' | 'lapsed' | 'abandoned';

/** Every status a monthly donation can have. */
export const MONTHLY_DONATION_STATUSES: readonly MonthlyDonationStatus[] = [
  'pending',
  'active',
  'stopped',
  'lapsed',
  'abandoned',
];

/** A monthly donation as it is kept, with the version it was read at. */
export interface MonthlyDonationSnapshot {
  id: string;
  version: number;
  accountId: string;
  /** The amount taken each month, in cents: the one pledged, or the last one its donor set. */
  amount: number;
  public: boolean;
  name: string | null;
  status: MonthlyDonationStatus;
  /** The provider's charges already received as donations: a charge counts once. */
  charges: string[];
  createdAt: string;
  /** When it ended, stopped or lapsed, by Port Ouvert's clock; null while it runs. */
  endedAt: string | null;
}
