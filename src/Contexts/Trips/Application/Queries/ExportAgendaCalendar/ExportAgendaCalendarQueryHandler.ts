import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { agendaCalendarSource } from '@Contexts/Trips/Domain/Agenda/AgendaCalendar';
import { IAgendaQueries } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaQueries';
import { renderTripCalendar } from '@Contexts/Trips/Domain/Trip/TripCalendar';

export type ExportAgendaCalendarQuery = { secret: string };

/**
 * A person's calendar link read by their calendar application (ADR 193): their entries and the stages and visits of their trips, as
 * an iCalendar file. No sign-in is asked, the secret is the proof; a secret renewed reads nothing.
 */
export class ExportAgendaCalendarQueryHandler extends QueryHandler<
  IAgendaQueries,
  ExportAgendaCalendarQuery,
  IResult<string>
> {
  constructor(
    queries: IAgendaQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ secret }: ExportAgendaCalendarQuery, _context: ExecutionContext): Promise<IResult<string>> {
    const agenda = await this.queries.findByCalendarSecret(secret);
    if (!agenda) return Result.fail(new NotFoundException('Trips', 'No calendar has this address'));
    const trips = await this.queries.tripsOfMember(agenda.ownerId);
    return Result.ok(renderTripCalendar(agendaCalendarSource(agenda, trips), this.clock()));
  }
}
