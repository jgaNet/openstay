import { MonthlyDonationRecord } from '@Contexts/Sustainability/Domain/MonthlyDonation/ReadModels';

/** What the readers of monthly donations read: one, and an account's own. Never an aggregate. */
export interface IMonthlyDonationQueries {
  findRecord(id: string): Promise<MonthlyDonationRecord | null>;
  /** The account's monthly donations, the most recently pledged first. */
  listByAccount(accountId: string): Promise<MonthlyDonationRecord[]>;
}
