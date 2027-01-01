import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { progressView } from '@Contexts/Trips/Domain/GuideProgress/GuideProgress';
import { IGuideProgressQueries } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressQueries';
import { IVisitGuideQueries } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideQueries';
import { VisitGuideSummary } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';

import { agendaItems, agendaTrips } from '@Contexts/Trips/Domain/Agenda/AgendaCalendar';
import { InvalidActivitySearch } from '@Contexts/Trips/Domain/Agenda/AgendaExceptions';
import { IAgendaQueries } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaQueries';
import { AgendaItemView, AgendaView } from '@Contexts/Trips/Domain/Agenda/ReadModels';
import { isDay } from '@Contexts/Trips/Domain/Trip/TripRules';

export type GetMyAgendaQuery = { from?: string; to?: string };

/**
 * The caller's calendar (ADR 193): their own entries and, read-only, the stages and visits of the trips they belong to, from `from`
 * (today, from Akoste's one clock, when none is given) to `to` (to the end, when none is given), with what overlaps and what is
 * booked, and the trips an entry may be attached to. A caller who kept nothing has an empty calendar, not a refusal.
 */
export class GetMyAgendaQueryHandler extends QueryHandler<IAgendaQueries, GetMyAgendaQuery, IResult<AgendaView>> {
  constructor(
    queries: IAgendaQueries,
    private readonly guides: IVisitGuideQueries,
    private readonly progress: IGuideProgressQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ from, to }: GetMyAgendaQuery, context: ExecutionContext): Promise<IResult<AgendaView>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    const today = this.clock().toISOString().slice(0, 10);
    if ((from !== undefined && !isDay(from)) || (to !== undefined && !isDay(to)) || (from && to && to < from)) {
      return Result.fail(new InvalidActivitySearch('the days are YYYY-MM-DD, the last on or after the first'));
    }
    const start = from ?? today;
    const end = to ?? null;

    const [agenda, trips, guides, progress] = await Promise.all([
      this.queries.findByOwner(caller.data.value),
      this.queries.tripsOfMember(caller.data.value),
      this.guides.summariesOfAgenda(caller.data.value),
      this.progress.ofAgenda(caller.data.value),
    ]);
    // The guide of each entry of the caller's own (ADR 243), with how many of its steps they finished.
    const guideOf = (item: AgendaItemView): VisitGuideSummary | null => {
      const guide = item.origin === 'entry' ? guides.get(item.id) : undefined;
      if (!guide) return null;
      const { stepIds, ...summary } = guide;
      return { ...summary, completedSteps: progressView(progress.get(item.id) ?? null, stepIds).completedSteps };
    };
    return Result.ok({
      today,
      from: start,
      to: end,
      items: agendaItems(agenda, trips, start, end).map(item => ({ ...item, guide: guideOf(item) })),
      trips: agendaTrips(trips, today),
      entries: agenda?.entries.length ?? 0,
    });
  }
}
