/**
 * The read side of the pass-through countries: what Regulations answers to an administrator, and what Pricing reads through its own
 * port to decide whether a quote carries a card fee line (feature 90). `[]` until the list is set.
 */
export interface IPassThroughQueries {
  /** The countries now, in alphabetical order. */
  countries(): Promise<string[]>;
}
