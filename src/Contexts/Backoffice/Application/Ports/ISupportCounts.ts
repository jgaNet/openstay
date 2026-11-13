/** What Support counts for the dashboard, in Backoffice's words, answered by an adapter over Support's read models (feature 99). */
export interface ISupportCounts {
  /** The claims waiting for a decision: open or answered. */
  claimsToDecide(): Promise<number>;
  /** The tickets not answered: opened, or replied to by their user, and not answered since. */
  ticketsUnanswered(): Promise<number>;
}
