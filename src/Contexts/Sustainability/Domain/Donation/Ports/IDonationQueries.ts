import { DonationRecord } from '@Contexts/Sustainability/Domain/Donation/ReadModels';

/** What the readers of donations read: one donation, and an account's donations. Never an aggregate. */
export interface IDonationQueries {
  findRecord(id: string): Promise<DonationRecord | null>;
  /** The account's donations, the most recently pledged first. */
  listByAccount(accountId: string): Promise<DonationRecord[]>;
}
