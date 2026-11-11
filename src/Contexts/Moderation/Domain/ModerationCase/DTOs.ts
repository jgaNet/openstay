import { ListingReportReason } from './ListingReportRules';

/** One report of a listing as the case keeps it: open until an administrator closes it (a later feature). */
export interface ListingReportSnapshot {
  id: string;
  reporterId: string;
  reason: ListingReportReason;
  details: string | null;
  reportedAt: string;
  status: 'OPEN';
}

/** The case of a listing as it is kept, with its version. */
export interface ModerationCaseSnapshot {
  id: string;
  version: number;
  listingId: string;
  reports: ListingReportSnapshot[];
}

/** What the reporting side says of the listing to the caller: whether it can be seen, and whether the caller is its host or a member. */
export interface ListingReporter {
  canSee: boolean;
  isHost: boolean;
  isMember: boolean;
}

/** One report of a listing, as the command asks for it. `at` is when it is made, read once at the edge. */
export interface ListingReportInput {
  reporterId: string;
  reason: string;
  details?: string;
  at: Date;
  reporter: ListingReporter;
}
