import { ReportReadModel } from '@Contexts/Moderation/Domain/Report/ReportReadModels';

/** What the screens read of the reports. */
export interface IReportQueries {
  read(id: string): Promise<ReportReadModel | null>;
}
