import { ReportQueueItem, ReportReadModel } from '@Contexts/Moderation/Domain/ModerationCase/ReadModels';

/** What the administrators read of the reports. */
export interface IReportQueries {
  read(id: string): Promise<ReportReadModel | null>;
  /** The open reports, the oldest first. */
  listOpen(): Promise<ReportQueueItem[]>;
  /** How many reports are open, of every kind (feature 99). */
  countOpen(): Promise<number>;
}
