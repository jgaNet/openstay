/** A version of the terms as anyone reads it (request 98). */
export interface TermsView {
  version: string;
  text: string;
  /** An ISO instant. */
  publishedAt: string;
  /** An ISO instant: when the version takes effect (terms, article 4.2). */
  effectiveAt: string;
}

/** The next version announced, before it takes effect: its text is read by its name. */
export interface UpcomingTermsView {
  version: string;
  /** An ISO instant. */
  effectiveAt: string;
  /** An ISO instant. */
  publishedAt: string;
}

/** The version in force, and the next one announced, or null when none is (terms, article 4.2). */
export interface CurrentTermsView extends TermsView {
  upcoming: UpcomingTermsView | null;
}
