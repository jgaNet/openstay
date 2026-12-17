/**
 * A report made about the listing, as Listings reads it for its history (ADR 167): who made it and why, the administrator's
 * decision on it, and the appeal of that decision.
 */
export interface ListingReportStory {
  reportId: string;
  reporterId: string;
  reason: string;
  at: string;
  status: 'open' | 'dismissed' | 'upheld';
  note: string | null;
  closedBy: string | null;
  closedAt: string | null;
  appeal: {
    status: 'open' | 'confirmed' | 'reversed';
    madeAt: string;
    answeredBy: string | null;
    answeredAt: string | null;
  } | null;
}

/** The reports made about a listing, answered from Moderation's read model (ADR 167). */
export interface IListingReports {
  aboutListing(listingId: string): Promise<ListingReportStory[]>;
}
