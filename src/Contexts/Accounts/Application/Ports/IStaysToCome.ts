/**
 * What closing an account asks of Booking: whether the account has a stay to come, as traveller or as host. Accounts owns this
 * port; the adapter over Booking's read side sits in Accounts' Infrastructure (docs/adr/0051-closing-an-account.md).
 */
export interface IStaysToCome {
  /** Whether this account has a stay to come at `at`: a booking requested or confirmed whose check-out is after today. */
  hasStayToCome(accountId: string, at: Date): Promise<boolean>;
}
