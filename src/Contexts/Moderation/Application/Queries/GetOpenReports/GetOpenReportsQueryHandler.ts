import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import { NotAnAdministrator } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseExceptions';
import { IReportQueries } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IReportQueries';
import { ReportQueueItem } from '@Contexts/Moderation/Domain/ModerationCase/ReadModels';

export type GetOpenReportsQuery = Record<string, never>;

/** The queue: every open report, whatever it is about, the oldest first. Only an administrator reads it. */
export class GetOpenReportsQueryHandler extends QueryHandler<
  IReportQueries,
  GetOpenReportsQuery,
  IResult<ReportQueueItem[]>
> {
  constructor(
    queries: IReportQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  async execute(_: GetOpenReportsQuery, context: ExecutionContext): Promise<IResult<ReportQueueItem[]>> {
    const caller = requireSignedIn(context, 'Moderation');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());

    return Result.ok(await this.queries.listOpen());
  }
}
