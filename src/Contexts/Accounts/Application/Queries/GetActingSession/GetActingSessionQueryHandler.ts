import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { actingAdministratorOf } from '@Contexts/Accounts/Application/ActingAdministrator';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IActingSessionQueries } from '@Contexts/Accounts/Domain/ActingSession/Ports/IActingSessionQueries';
import { ActingSessionView } from '@Contexts/Accounts/Domain/ActingSession/ActingSessionReadModels';

/**
 * The administrator's open acting session (ADR 125), read with their own token or with the session's: whom they act as, why and
 * until when. None open is not found; anyone who is not an administrator is refused (NotAllowed).
 */
export class GetActingSessionQueryHandler extends QueryHandler<
  IActingSessionQueries,
  Record<string, never>,
  IResult<ActingSessionView>
> {
  constructor(
    queries: IActingSessionQueries,
    private readonly accounts: IAccountQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  protected async guard(_: Record<string, never>, context: ExecutionContext): Promise<IResult<unknown>> {
    const administrator = actingAdministratorOf(context);
    if (!administrator) return Result.fail(new NotAllowedException('Accounts', 'Authentication required'));
    if (context.auth.role === Role.ADMIN || (await this.accounts.isAdministrator(administrator))) return Result.ok();
    return Result.fail(new NotAllowedException('Accounts', 'Only an administrator reads their acting session'));
  }

  async execute(_: Record<string, never>, context: ExecutionContext): Promise<IResult<ActingSessionView>> {
    const view = await this.queries.findOpenViewOf(actingAdministratorOf(context)!, this.clock());
    if (!view) return Result.fail(new NotFoundException('Accounts', 'You are not acting as any account'));
    return Result.ok(view);
  }
}
