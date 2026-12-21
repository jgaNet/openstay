import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAgendaQueries } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaQueries';

/**
 * The secret of the caller's agenda calendar link (ADR 192), or null before their agenda is opened: renewing the link opens it.
 */
export class GetAgendaCalendarLinkQueryHandler extends QueryHandler<
  IAgendaQueries,
  Record<string, never>,
  IResult<{ secret: string | null }>
> {
  async execute(_query: Record<string, never>, context: ExecutionContext): Promise<IResult<{ secret: string | null }>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    const agenda = await this.queries.findByOwner(caller.data.value);
    return Result.ok({ secret: agenda?.calendarSecret ?? null });
  }
}
