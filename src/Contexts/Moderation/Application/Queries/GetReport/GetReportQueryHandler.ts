import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import {
  NotAnAdministrator,
  ReportNotFound,
} from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseExceptions';
import { IReportQueries } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IReportQueries';
import { ReportReadModel, WithReportDigest } from '@Contexts/Moderation/Domain/ModerationCase/ReadModels';
import { digestOfReport } from '@Contexts/Moderation/Domain/ModerationCase/ReportDigest';

export type GetReportQuery = { id: string };

/** An administrator reads a report, open or closed, by the id it was born with. Nobody else does. It carries the digest an
 * approval of a decision on it binds (ADR 117). */
export class GetReportQueryHandler extends QueryHandler<
  IReportQueries,
  GetReportQuery,
  IResult<WithReportDigest<ReportReadModel>>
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
    { id }: GetReportQuery,
    _context: ExecutionContext,
  ): Promise<IResult<WithReportDigest<ReportReadModel>>> {
    const report = await this.queries.read(id);
    return report ? Result.ok({ ...report, digest: digestOfReport(report) }) : Result.fail(new ReportNotFound(id));
  }
}
