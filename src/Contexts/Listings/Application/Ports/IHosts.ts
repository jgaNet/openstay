/** What a professional host declared about the business it trades as: a listing shows it of its host (request 78). */
export interface HostTrader {
  legalName: string;
  registrationNumber: string;
  address: string;
}

/**
 * What Listings needs to know about the people around a listing, and Accounts' business: whether an account is a host, and the
 * trader information a host declared. Listings owns the questions; the answers come from an adapter over Accounts' read model
 * (ADR 3, ADR 80).
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
  /** The trader information the host declared, or `null` while it is private (request 78). */
  traderOf(hostId: string): Promise<HostTrader | null>;
}
