/**
 * Whether an account is a host: the one fact a payout account needs about the people around it, and Accounts' business.
 * Payments owns the question; the answer comes from an adapter over Accounts' read model (docs/adr/0031).
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
}
