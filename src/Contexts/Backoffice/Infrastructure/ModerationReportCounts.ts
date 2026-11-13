import { IReportCounts } from '@Contexts/Backoffice/Application/Ports/IReportCounts';
import { IReportQueries } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IReportQueries';

/** Answers the open reports from Moderation's read model. */
export class ModerationReportCounts implements IReportCounts {
  constructor(private readonly reports: IReportQueries) {}

  open(): Promise<number> {
    return this.reports.countOpen();
  }
}
