/** What Payments counts for the dashboard, in Backoffice's words, answered by an adapter over Payments' read model (feature 99). */
export interface IPaymentCounts {
  /** The payments at the provider that failed from `from` (included) to `to` (excluded), each once. */
  failedBetween(from: string, to: string): Promise<number>;
  /** The payouts owed whose check-in has begun by `day` (YYYY-MM-DD, UTC) and that wait for a payout account or a dispute. */
  heldOn(day: string): Promise<number>;
}
