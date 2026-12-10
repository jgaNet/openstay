import { MonthlyDonationStatus } from './DTOs';

/** A monthly donation as it is kept, for the readers: its donor, what it gives, and how many months it gave. */
export interface MonthlyDonationRecord {
  id: string;
  accountId: string;
  amount: number;
  public: boolean;
  name: string | null;
  status: MonthlyDonationStatus;
  /** How many months the provider took, each one a donation of its own. */
  monthsPaid: number;
  createdAt: string;
  endedAt: string | null;
}

/**
 * A monthly donation as its donor reads it (ADR 139): `payUrl` is the provider's page where the first month is paid, null until the
 * provider answered; `monthsPaid` counts the months taken, each one a donation in the donor's own donations.
 */
export interface MonthlyDonationView {
  id: string;
  amount: number;
  public: boolean;
  name: string | null;
  status: MonthlyDonationStatus;
  payUrl: string | null;
  monthsPaid: number;
  createdAt: string;
  endedAt: string | null;
}
