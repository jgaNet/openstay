import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { actingAdministratorOf } from '@Contexts/Accounts/Application/ActingAdministrator';
import { IActingSessions } from '@Contexts/Accounts/Application/Ports/IActingSessions';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

import { EndActingAsCommandEvent } from './EndActingAsCommandEvent';

/**
 * An administrator ends their acting session (ADR 125), with their own token or with the session's. Only an administrator reaches
 * it (NotAllowed otherwise); the session refuses anyone but the administrator who started it, and one that is over already.
 * Answers the session and when it ended; its token proves nothing from then on.
 */
export class EndActingAsCommandHandler extends CommandHandler<EndActingAsCommandEvent> {
  constructor(
    private readonly sessions: IActingSessions,
    private readonly queries: IAccountQueries,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: EndActingAsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const administrator = actingAdministratorOf(context);
    if (!administrator) return Result.fail(new NotAllowedException('Accounts', 'Authentication required'));
    if (context.auth.role === Role.ADMIN || (await this.queries.isAdministrator(administrator))) return Result.ok();
    return Result.fail(new NotAllowedException('Accounts', 'Only an administrator ends an acting session'));
  }

  async execute({ payload }: EndActingAsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const session = await this.sessions.findById(payload.sessionId);
    if (!session) {
      return Result.fail(new NotFoundException('Accounts', 'No such acting session', { sessionId: payload.sessionId }));
    }

    const ended = session.endActing({ by: new Id(actingAdministratorOf(context)!), at: this.clock() });
    if (ended.isFailure()) return ended;

    const saved = await this.sessions.save(session);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(session, context);
    return Result.ok({ id: session._id.value, endedAt: session.endedAt!.toISOString() });
  }
}
