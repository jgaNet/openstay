import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { Exception, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { FollowingStages, planStageMove, StageMovePlan } from '@Contexts/Trips/Domain/Trip/StageMove';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';

export type PreviewStageMoveQuery = {
  id: string;
  stageId: string;
  checkIn: string;
  checkOut?: string;
  following?: string;
  extendTrip?: boolean;
  moveVisits?: boolean;
};

/** What a move would do, or the rule that would refuse it: the move's own answer, with nothing changed. */
export type StageMovePreview =
  | ({ possible: true } & Omit<StageMovePlan, 'stages' | 'visits'> & {
        stages: { id: string; place: string; checkIn: string; checkOut: string }[];
      })
  | { possible: false; error: string; message: string; context: Record<string, unknown> };

/**
 * What moving a stage would do (ADR 228): the trip's days, its stages and each thing moved, from and to, or the rule that would refuse
 * the move, read by the same rule the move decides by, on the trip as it is kept. It changes nothing. To anyone not a member it is
 * refused NotATripMember.
 */
export class PreviewStageMoveQueryHandler extends QueryHandler<
  ITripQueries,
  PreviewStageMoveQuery,
  IResult<StageMovePreview>
> {
  async execute(query: PreviewStageMoveQuery, context: ExecutionContext): Promise<IResult<StageMovePreview>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    const trip = await this.queries.findRecord(query.id);
    if (!trip) return Result.fail(tripNotFound());
    if (!trip.members.some(m => m.accountId === caller.data.value)) return Result.fail(new NotATripMember());
    if (!trip.stages.some(stage => stage.id === query.stageId))
      return Result.fail(new NotFoundException('Trips', 'Stage not found'));

    const plan = planStageMove(trip, {
      stageId: query.stageId,
      checkIn: query.checkIn,
      checkOut: query.checkOut,
      following: query.following as FollowingStages | undefined,
      extendTrip: query.extendTrip,
      moveVisits: query.moveVisits,
    });
    if (plan.isFailure()) {
      const error = plan.error as Exception;
      return Result.ok({
        possible: false,
        error: error.type,
        message: error.message,
        context: (error.context ?? {}) as Record<string, unknown>,
      });
    }
    const { stages, from, to, stagesMoved, visitsMoved, tripDays } = plan.data;
    return Result.ok({
      possible: true,
      from,
      to,
      stagesMoved,
      visitsMoved,
      tripDays,
      stages: stages.map(stage => ({
        id: stage.id,
        place: stage.place.name,
        checkIn: stage.checkIn,
        checkOut: stage.checkOut,
      })),
    });
  }
}
