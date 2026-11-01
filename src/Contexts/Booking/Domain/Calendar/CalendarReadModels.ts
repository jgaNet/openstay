/** One night of a calendar as a screen reads it: whether a traveller may book it. */
export interface NightAvailability {
  /** The night, YYYY-MM-DD. */
  date: string;
  available: boolean;
}
