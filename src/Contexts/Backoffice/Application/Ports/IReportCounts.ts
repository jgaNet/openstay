/** What Moderation counts for the dashboard, in Backoffice's words, answered by an adapter over Moderation's read model (feature 99). */
export interface IReportCounts {
  /** The reports not yet closed, of every kind. */
  open(): Promise<number>;
}
