/**
 * Booking's answer to Accounts about the stays an account has to come (feature 50, ADR 54): whether the account has a booking confirmed
 * or requested whose check-out is after the day `at` is on, as its traveller or as the host of its listing. Accounts asks it before a
 * closing, through a port of its own; the answer is a fact of Booking's, read at the moment asked.
 */
export interface IStaysToComeRecords {
  hasStayToCome(accountId: string, at: string): Promise<boolean>;
}
