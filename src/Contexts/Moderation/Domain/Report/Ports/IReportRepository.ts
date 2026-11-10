import { IResult } from '@Architecture/Domain';

import { Report } from '@Contexts/Moderation/Domain/Report/Report';

/** The reports in storage. */
export interface IReportRepository {
  findById(id: string): Promise<Report | null>;
  save(report: Report): Promise<IResult<undefined>>;
}
