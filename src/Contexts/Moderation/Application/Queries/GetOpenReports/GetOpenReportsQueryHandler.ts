import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import { NotAnAdministrator } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseExceptions';
import { IReportQueries } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IReportQueries';
import { ReportQueueItem, WithReportDigest } from '@Contexts/Moderation/Domain/ModerationCase/ReadModels';
import { digestOfReport } from '@Contexts/Moderation/Domain/ModerationCase/ReportDigest';

export type GetOpenReportsQuery = Record<string, never>;

/** The queue: every open report, whatever it is about, the oldest first. Only an administrator reads it. Each carries the digest an
 * approval of a decision on it binds (ADR 117). */
export class GetOpenReportsQueryHandler extends QueryHandler<
  IReportQueries,
  GetOpenReportsQuery,
  IResult<WithReportDigest<ReportQueueItem>[]>
> {
  constructor(
    queries: IReportQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Moderation');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());
    return Result.ok();
  }

  async execute(
    _: GetOpenReportsQuery,
    _context: ExecutionContext,
  ): Promise<IResult<WithReportDigest<ReportQueueItem>[]>> {
    const open = await this.queries.listOpen();
    return Result.ok(open.map(report => ({ ...report, digest: digestOfReport({ ...report, status: 'open' }) })));
  }
}
