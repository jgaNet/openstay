import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';

import { IAdministrators } from '@Contexts/Tracker/Application/Ports/IAdministrators';
import { IOperationRecords } from '@Contexts/Tracker/Application/Ports/IOperationRecords';
import { OperationRecord } from '@Contexts/Tracker/Application/ReadModel/OperationRecord';

type Filters = { traceId?: string };

/** Listing every operation is an administrator's view; Accounts says who is one, through the Tracker's port (ADR 155). */
export class GetOperationsQueryHandler extends QueryHandler<IOperationRecords, Filters, IResult<OperationRecord[]>> {
  constructor(
    queries: IOperationRecords,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  protected async guard(_: Filters, { auth }: ExecutionContext): Promise<IResult<unknown>> {
    if (!auth.subjectId || !(await this.administrators.isAdministrator(auth.subjectId))) {
      return Result.fail(new NotAllowedException('Tracker', 'Only an administrator can list operations'));
    }
    return Result.ok();
  }

  async execute(filters: Filters): Promise<IResult<OperationRecord[]>> {
    const records = filters?.traceId ? await this.queries.findByTraceId(filters.traceId) : await this.queries.findAll();

    return Result.ok(records);
  }
}
