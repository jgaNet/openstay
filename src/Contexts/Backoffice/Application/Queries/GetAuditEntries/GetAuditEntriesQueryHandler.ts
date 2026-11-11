import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Backoffice/Application/Ports/IAdministrators';
import { NotAnAdministrator } from '@Contexts/Backoffice/Domain/AuditEntry/AuditEntryExceptions';
import { IAuditEntryQueries } from '@Contexts/Backoffice/Domain/AuditEntry/Ports/IAuditEntryQueries';
import { AuditEntryReadModel } from '@Contexts/Backoffice/Domain/AuditEntry/ReadModels';

export interface GetAuditEntriesQuery {
  subjectId: string;
}

/** The entries about one subject, the oldest first. Only an administrator reads the audit log; a subject with no entry reads `[]`. */
export class GetAuditEntriesQueryHandler extends QueryHandler<
  IAuditEntryQueries,
  GetAuditEntriesQuery,
  IResult<AuditEntryReadModel[]>
> {
  constructor(
    queries: IAuditEntryQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  async execute(query: GetAuditEntriesQuery, context: ExecutionContext): Promise<IResult<AuditEntryReadModel[]>> {
    const caller = requireSignedIn(context, 'Backoffice');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());

    return Result.ok(await this.queries.ofSubject(query.subjectId));
  }
}
