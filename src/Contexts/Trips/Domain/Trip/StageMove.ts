import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { TripStage, TripVisit } from './DTOs';
import {
  BookingDatesDiffer,
  InvalidStage,
  StageOutsideTrip,
  StagesOverlap,
  StageTooShort,
  VisitOutsideTrip,
} from './TripExceptions';
import { addDays, checkSpan, checkStage, daysBetween } from './TripRules';

/**
 * What the other stages do when one moves (ADR 228): `keep`, they stay; `shift`, every stage after it moves by as much as its
 * departure moved; `adjust`, the stage before it ends on its new arrival and the stage after it starts on its new departure, when
 * they touched it or would overlap it.
 */
export const FOLLOWING_STAGES = ['keep', 'shift', 'adjust'] as const;
export type FollowingStages = (typeof FOLLOWING_STAGES)[number];

/** A move of a stage, as a member asks for it: the dates it is to have, never a number of days, so that asked twice it moves nothing. */
export interface StageMoveInput {
  stageId: string;
  checkIn: string;
  /** Its departure; when not given, it keeps as many nights as it has. */
  checkOut?: string;
  following?: FollowingStages;
  /** Whether the trip's days widen to hold every stage; otherwise a stage outside them is refused. */
  extendTrip?: boolean;
  /** Whether the visits of the days of every stage moved move with it; true unless said otherwise. */
  moveVisits?: boolean;
}

/** The days of a stage or a trip, before and after a move. */
export interface Span {
  checkIn: string;
  checkOut: string;
}

/** What a move does to the trip: its days, its stages and its visits as it leaves them, and each thing it moves, from and to. */
export interface StageMovePlan {
  from: string;
  to: string;
  stages: TripStage[];
  visits: TripVisit[];
  stagesMoved: { stageId: string; place: string; before: Span; after: Span }[];
  visitsMoved: { visitId: string; title: string; before: string; after: string }[];
  tripDays: { before: { from: string; to: string }; after: { from: string; to: string } } | null;
}

/** The trip as a move reads it: its days, its stages, its visits. Plain data, from the aggregate or from its read model. */
export interface TripToMove {
  from: string;
  to: string;
  stages: TripStage[];
  visits: TripVisit[];
}

const live = (stage: TripStage) => stage.bookingId !== null && !stage.bookingCancelled;
const byArrival = (a: { checkIn: string }, b: { checkIn: string }) => a.checkIn.localeCompare(b.checkIn);

/**
 * Decides a move of a stage on a trip, with nothing changed (ADR 228): the trip moves it with this rule and its preview answers this
 * rule, so the preview is what the move does. A move is whole or refused whole: an Akoste booking never moves (BookingDatesDiffer), two
 * stages never share a night (StagesOverlap), a neighbour keeps a night (StageTooShort), every stage and visit stays within the trip's
 * days unless they widen (StageOutsideTrip, VisitOutsideTrip), and the trip lasts at most 60 days.
 */
export function planStageMove(trip: TripToMove, input: StageMoveInput): IResult<StageMovePlan> {
  const current = trip.stages.find(stage => stage.id === input.stageId);
  if (!current) return Result.fail(new NotFoundException('Trips', 'Stage not found'));
  const nights = daysBetween(current.checkIn, current.checkOut);
  const checked = checkStage({
    place: current.place,
    checkIn: input.checkIn,
    checkOut: input.checkOut ?? (typeof input.checkIn === 'string' ? addDays(input.checkIn, nights) : input.checkIn),
  });
  if (checked.isFailure()) return Result.fail(checked.error);
  const target: Span = { checkIn: checked.data.checkIn, checkOut: checked.data.checkOut };
  const following = input.following ?? 'keep';
  if (!FOLLOWING_STAGES.includes(following))
    return Result.fail(new InvalidStage('the other stages are kept, shifted or adjusted'));

  // Where each stage the move moves goes, by its id.
  const moves = new Map<string, Span>();
  if (target.checkIn !== current.checkIn || target.checkOut !== current.checkOut) moves.set(current.id, target);
  const others = trip.stages.filter(stage => stage.id !== current.id).sort(byArrival);
  if (following === 'shift') {
    const delta = daysBetween(current.checkOut, target.checkOut);
    if (delta !== 0)
      for (const stage of others.filter(other => other.checkIn >= current.checkOut))
        moves.set(stage.id, { checkIn: addDays(stage.checkIn, delta), checkOut: addDays(stage.checkOut, delta) });
  } else if (following === 'adjust') {
    const before = [...others].reverse().find(other => other.checkIn < current.checkIn);
    if (
      before &&
      (before.checkOut === current.checkIn || before.checkOut > target.checkIn) &&
      before.checkOut !== target.checkIn
    )
      moves.set(before.id, { checkIn: before.checkIn, checkOut: target.checkIn });
    const after = others.find(other => other.checkIn >= current.checkOut);
    if (
      after &&
      (after.checkIn === current.checkOut || after.checkIn < target.checkOut) &&
      after.checkIn !== target.checkOut
    )
      moves.set(after.id, { checkIn: target.checkOut, checkOut: after.checkOut });
  }

  for (const [stageId, span] of moves) {
    const stage = trip.stages.find(each => each.id === stageId)!;
    if (live(stage)) return Result.fail(new BookingDatesDiffer(stage.bookingId!));
    if (span.checkIn >= span.checkOut) return Result.fail(new StageTooShort(stageId));
  }

  const stages = trip.stages.map(stage => ({ ...stage, ...(moves.get(stage.id) ?? {}) })).sort(byArrival);
  for (let i = 1; i < stages.length; i++)
    if (stages[i].checkIn < stages[i - 1].checkOut) {
      const moved = moves.has(stages[i].id) ? stages[i] : stages[i - 1];
      return Result.fail(new StagesOverlap(moved.checkIn, moved.checkOut));
    }

  let from = trip.from;
  let to = trip.to;
  const outside = stages.find(stage => stage.checkIn < from || stage.checkOut > to);
  if (outside) {
    if (!input.extendTrip) return Result.fail(new StageOutsideTrip(outside.checkIn, outside.checkOut));
    from = stages.reduce((first, stage) => (stage.checkIn < first ? stage.checkIn : first), from);
    to = stages.reduce((last, stage) => (stage.checkOut > last ? stage.checkOut : last), to);
  }
  const span = checkSpan(from, to);
  if (span.isFailure()) return Result.fail(span.error);

  // The visits of a moved stage's nights move as far as its arrival moved, read from where the stage was.
  const visitMoves = new Map<string, string>();
  if (input.moveVisits !== false)
    for (const [stageId, after] of moves) {
      const before = trip.stages.find(each => each.id === stageId)!;
      const delta = daysBetween(before.checkIn, after.checkIn);
      if (delta === 0) continue;
      for (const visit of trip.visits)
        if (visit.day >= before.checkIn && visit.day < before.checkOut && !visitMoves.has(visit.id))
          visitMoves.set(visit.id, addDays(visit.day, delta));
    }
  const visits = trip.visits.map(visit =>
    visitMoves.has(visit.id) ? { ...visit, day: visitMoves.get(visit.id)! } : visit,
  );
  const away = visits.find(visit => visit.day < from || visit.day > to);
  if (away) return Result.fail(new VisitOutsideTrip(away.day));

  return Result.ok({
    from,
    to,
    stages,
    visits: [...visits].sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? '').localeCompare(b.time ?? '')),
    stagesMoved: [...moves].map(([stageId, after]) => {
      const before = trip.stages.find(each => each.id === stageId)!;
      return {
        stageId,
        place: before.place.name,
        before: { checkIn: before.checkIn, checkOut: before.checkOut },
        after,
      };
    }),
    visitsMoved: [...visitMoves].map(([visitId, after]) => {
      const before = trip.visits.find(each => each.id === visitId)!;
      return { visitId, title: before.title, before: before.day, after };
    }),
    tripDays:
      from !== trip.from || to !== trip.to ? { before: { from: trip.from, to: trip.to }, after: { from, to } } : null,
  });
}
