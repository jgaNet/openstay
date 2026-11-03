/**
 * Whether an account has a stay to come, as Booking says it at the moment asked (feature 50): a booking confirmed or requested whose
 * check-out is after today, as its traveller or as the host of its listing. Accounts asks it before it closes the account (ADR 54).
 */
export interface IStaysToCome {
  hasStayToCome(accountId: string, at: string): Promise<boolean>;
}
