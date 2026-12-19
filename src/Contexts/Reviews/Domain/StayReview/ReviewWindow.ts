/** A review is written from the check-out day (ADR 179), up to this many days after it; the window closing publishes what is written. */
export const REVIEW_WINDOW_DAYS = 14;

/** The day `days` after `date` (both `YYYY-MM-DD`), in UTC; a negative number goes back. */
export function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Whether `today` is in the window of a stay checked out on `checkOut`: from that day, and at most 14 days after it (ADR 179). */
export function isInReviewWindow(checkOut: string, today: string): boolean {
  return today >= checkOut && today <= addDays(checkOut, REVIEW_WINDOW_DAYS);
}

/** Whether the window of a stay checked out on `checkOut` has closed on `today`. */
export function windowClosed(checkOut: string, today: string): boolean {
  return today > addDays(checkOut, REVIEW_WINDOW_DAYS);
}

/**
 * Whether the reviews of a stay are published on `today`: the two are published together, when both are written or the window
 * has closed (ADR 60). Each review is published with the other one, so a review's publication is this rule on its stay.
 */
export function isPublished(checkOut: string, today: string, bothWritten: boolean): boolean {
  return bothWritten || windowClosed(checkOut, today);
}
