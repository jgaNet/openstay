import { IResult } from '@Architecture/Domain';

import { CaseSubject } from '@Contexts/Moderation/Domain/ModerationCase/DTOs';
import { ModerationCase } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCase';

/** The cases in storage: one per subject that was reported, holding its reports. */
export interface IModerationCaseRepository {
  findBySubject(subject: CaseSubject): Promise<ModerationCase | null>;
  /** The case that holds the report with this id, if any. */
  findByReport(reportId: string): Promise<ModerationCase | null>;
  save(moderationCase: ModerationCase): Promise<IResult<undefined>>;
}
