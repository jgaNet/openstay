import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import { NotAnAdministrator } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseExceptions';
import { IReportQueries } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IReportQueries';
import { AppealQueueItem, WithReportDigest } from '@Contexts/Moderation/Domain/ModerationCase/ReadModels';
import { digestOfAppeal } from '@Contexts/Moderation/Domain/ModerationCase/ReportDigest';

export type GetOpenAppealsQuery = Record<string, never>;

/**
 * The appeals waiting for an answer, beside the open reports (ADR 154), the oldest first. Only an administrator reads them. Each carries
 * the digest an approval of an answer to it binds (ADR 117).
 */
export class GetOpenAppealsQueryHandler extends QueryHandler<
  IReportQueries,
  GetOpenAppealsQuery,
  IResult<WithReportDigest<AppealQueueItem>[]>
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
    _: GetOpenAppealsQuery,
    _context: ExecutionContext,
  ): Promise<IResult<WithReportDigest<AppealQueueItem>[]>> {
    const open = await this.queries.listOpenAppeals();
    return Result.ok(
      open.map(appeal => ({
        ...appeal,
        digest: digestOfAppeal({
          reportId: appeal.reportId,
          kind: appeal.kind,
          subjectId: appeal.subjectId,
          reason: appeal.reason,
          status: 'open',
        }),
      })),
    );
  }
}
