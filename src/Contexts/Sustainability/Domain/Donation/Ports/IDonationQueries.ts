import { DonationRecord, DonorView } from '@Contexts/Sustainability/Domain/Donation/ReadModels';

/** What the readers of donations read: one donation, an account's donations, and a month's public donors. Never an aggregate. */
export interface IDonationQueries {
  findRecord(id: string): Promise<DonationRecord | null>;
  /** The account's donations, the most recently pledged first. */
  listByAccount(accountId: string): Promise<DonationRecord[]>;
  /**
   * The public donations paid from `from` up to `to` (written as paid times are), the largest first and, of two of the same amount, the one
   * paid first; a donation that is not public, or not paid, is never listed (request 81).
   */
  listPublicPaidDonors(from: string, to: string): Promise<DonorView[]>;
}
