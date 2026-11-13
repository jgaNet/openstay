/** Whether payouts are paused, since when (ISO 8601) and why; `since` and `reason` are `null` when they are not (feature 100). */
export interface PayoutStatusView {
  paused: boolean;
  since: string | null;
  reason: string | null;
}
