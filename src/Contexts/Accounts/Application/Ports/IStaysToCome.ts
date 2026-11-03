/**
 * Whether an account has a stay to come, as traveller or as host, which Accounts asks Booking through this port before it
 * closes the account (ADR 52). Booking owns the answer: a stay is a fact of the calendar, not of the account.
 */
export interface IStaysToCome {
  hasStayToCome(accountId: string, at: Date): Promise<boolean>;
}
