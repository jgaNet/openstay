import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import {
  NotAnAdministrator,
  ReportNotFound,
} from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseExceptions';
import { IReportQueries } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IReportQueries';
import { ReportReadModel } from '@Contexts/Moderation/Domain/ModerationCase/ReadModels';

export type GetReportQuery = { id: string };

/** An administrator reads a report, open or closed, by the id it was born with. Nobody else does. */
export class GetReportQueryHandler extends QueryHandler<IReportQueries, GetReportQuery, IResult<ReportReadModel>> {
  constructor(
    queries: IReportQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  async execute({ id }: GetReportQuery, context: ExecutionContext): Promise<IResult<ReportReadModel>> {
    const caller = requireSignedIn(context, 'Moderation');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());

    const report = await this.queries.read(id);
    return report ? Result.ok(report) : Result.fail(new ReportNotFound(id));
  }
}
