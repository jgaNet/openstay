import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import { IFlagQueries } from '@Contexts/Moderation/Domain/AccountWatch/Ports/IFlagQueries';
import { FlagReadModel } from '@Contexts/Moderation/Domain/AccountWatch/ReadModels';
import { NotAnAdministrator } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseExceptions';

export type GetFlagsQuery = Record<string, never>;

/** Every flag of every account, the newest first (feature 68). Only an administrator reads them; the flagged account is never told. */
export class GetFlagsQueryHandler extends QueryHandler<IFlagQueries, GetFlagsQuery, IResult<FlagReadModel[]>> {
  constructor(
    queries: IFlagQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  async execute(_: GetFlagsQuery, context: ExecutionContext): Promise<IResult<FlagReadModel[]>> {
    const caller = requireSignedIn(context, 'Moderation');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());

    return Result.ok(await this.queries.listAll());
  }
}
