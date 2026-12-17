import { IListingReports, ListingReportStory } from '@Contexts/Listings/Application/Ports/IListingReports';
import { IReportQueries } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IReportQueries';

/** Answers Listings' IListingReports from Moderation's read model: the reports made about the listing (ADR 167). Moderation owns them. */
export class ReportsOfListings implements IListingReports {
  constructor(private readonly reports: IReportQueries) {}

  async aboutListing(listingId: string): Promise<ListingReportStory[]> {
    return (await this.reports.listAbout('listing', listingId)).map(report => ({
      reportId: report.id,
      reporterId: report.reporterId,
      reason: report.reason,
      at: report.createdAt,
      status: report.status,
      note: report.note,
      closedBy: report.closedBy,
      closedAt: report.closedAt,
      appeal: report.appeal
        ? {
            status: report.appeal.status,
            madeAt: report.appeal.madeAt,
            answeredBy: report.appeal.answeredBy,
            answeredAt: report.appeal.answeredAt,
          }
        : null,
    }));
  }
}
