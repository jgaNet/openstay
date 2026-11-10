/** A review is written from the day after the check-out, up to this many days after it; it is published the day after that. */
export const REVIEW_WINDOW_DAYS = 14;

/** The day `days` after `date` (both `YYYY-MM-DD`), in UTC; a negative number goes back. */
export function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Whether `today` is in the window of a stay checked out on `checkOut`: after it, and at most 14 days after it. */
export function isInReviewWindow(checkOut: string, today: string): boolean {
  return today > checkOut && today <= addDays(checkOut, REVIEW_WINDOW_DAYS);
}

/** Whether a review of a stay checked out on `checkOut` is published on `today`: its window has closed. */
export function isPublished(checkOut: string, today: string): boolean {
  return today > addDays(checkOut, REVIEW_WINDOW_DAYS);
}
