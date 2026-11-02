/**
 * Whether an account is a host: the one fact a host's dashboard needs about the person who asks, and Accounts' business.
 * Booking owns the question; the answer comes from an adapter over Accounts' read model (ADR 24).
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
}
