/**
 * Whether an account is a host: the one fact a listing needs about the people around it, and Accounts'
 * business. Listings owns the question; the answer comes from an adapter over Accounts' read model (ADR 3).
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
}
