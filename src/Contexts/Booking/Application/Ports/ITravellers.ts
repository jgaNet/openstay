/**
 * Whether an account is a traveller: a fact Accounts owns, asked through a port Booking owns. The adapter over
 * Accounts' read model sits in Booking's Infrastructure, so Booking never imports Accounts' application
 * (docs/adr/0005-quotes-and-the-tourist-tax.md).
 */
export interface ITravellers {
  isTraveller(accountId: string): Promise<boolean>;
}
