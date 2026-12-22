/** What a professional host declared about the business it trades as: a listing shows it of its host (request 78). */
export interface HostTrader {
  legalName: string;
  registrationNumber: string;
  address: string;
  /** The consumer mediator the host adheres to, which a consumer traveller may turn to (terms, article 6.9); null when none is named. */
  mediator: { name: string; website: string } | null;
}

/**
 * What Listings needs to know about the people around a listing, and Accounts' business: whether an account is a host, the
 * trader information a host declared, and whether its account is a demo account. Listings owns the questions; the answers come from an adapter over Accounts' read model
 * (ADR 3, ADR 80).
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
  /** The trader information the host declared, or `null` while it is private (request 78). */
  traderOf(hostId: string): Promise<HostTrader | null>;
  /** The language the host reads in, as a tag (`fr`, `en-GB`), or `null` when there is no such account: a new listing is written in it. */
  languageOf(hostId: string): Promise<string | null>;
  /** Whether an administrator marked the host's account as a demo account: each of its listings then shows as an example. */
  isDemo(hostId: string): Promise<boolean>;
  /** Whether the account is a test account (ADR 212): a test host's listings are read by test accounts only. */
  isTester(accountId: string): Promise<boolean>;
}
