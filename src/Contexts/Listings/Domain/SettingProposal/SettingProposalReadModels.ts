/** A proposed setting waiting for an administrator, as the queue reads it (ADR 124): its words, its family, and who proposed it. */
export interface SettingProposalView {
  id: string;
  wording: string;
  family: string;
  openedAt: string;
  /** The listings that propose it now, oldest first: what the decision will settle. */
  listings: { id: string; title: string; hostId: string }[];
}
