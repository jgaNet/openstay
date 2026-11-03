/**
 * What Accounts reads of a closing account's stays: a read-model port Booking owns, answered from committed rows. Accounts
 * adapts it to its own StaysToCome port (docs/adr/0051-closing-an-account.md).
 */
export interface IStaysToComeQueries {
  /**
   * Whether this account has a stay to come at `at`, as traveller or as host: a booking requested or confirmed whose check-out
   * is after today. A request whose time has passed no longer holds its nights, so it is not a stay to come.
   */
  hasStayToCome(accountId: string, at: Date): Promise<boolean>;
}
