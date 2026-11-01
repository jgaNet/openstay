/**
 * Booking's question to Accounts, in Booking's words (owned port, ADR 5): is this account a traveller?
 * The roles stay Accounts' business; an adapter over its read model answers.
 */
export interface ITravellers {
  isTraveller(accountId: string): Promise<boolean>;
}
