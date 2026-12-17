import { ReportKind } from '@Contexts/Moderation/Domain/ModerationCase/DTOs';
import {
  AppealQueueItem,
  ReportQueueItem,
  ReportReadModel,
} from '@Contexts/Moderation/Domain/ModerationCase/ReadModels';

/** What the administrators read of the reports. */
export interface IReportQueries {
  read(id: string): Promise<ReportReadModel | null>;
  /** Every report made about one thing, oldest first, whatever became of it (ADR 167). */
  listAbout(kind: ReportKind, subjectId: string): Promise<ReportReadModel[]>;
  /** The open reports, the oldest first. */
  listOpen(): Promise<ReportQueueItem[]>;
  /** How many reports are open, of every kind (feature 99). */
  countOpen(): Promise<number>;
  /** The appeals waiting for an answer, the oldest first (ADR 154). */
  listOpenAppeals(): Promise<AppealQueueItem[]>;
}
