/** What a listing's calendar is when it is stored: its blocked nights as YYYY-MM-DD, and the version it was read at. */
export interface CalendarSnapshot {
  id: string;
  listingId: string;
  blockedNights: string[];
  version: number;
}
