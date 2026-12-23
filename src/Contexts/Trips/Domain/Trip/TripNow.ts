import { TripStage, TripVisit } from './DTOs';
import { addDays } from './TripRules';

/** Where a day falls in a trip: before its first day, within it (its last day, the last departure, included), or after it. */
export type TripPhase = 'before' | 'during' | 'after';

/**
 * Something the members should settle, from a day on (the trips storm, « que faire maintenant »): nights no stage holds, a stage with
 * nowhere to sleep yet, a booking cancelled or not yet accepted by its host, a visit still to book. Each names the day it is for.
 */
export type TripProblem =
  | { kind: 'nightsWithoutStage'; day: string; days: string[]; fixes: NightsFix[] }
  | { kind: 'stageNotBooked'; day: string; stageId: string; place: string }
  | { kind: 'bookingCancelled'; day: string; stageId: string; place: string; bookingId: string }
  | { kind: 'bookingAwaitingHost'; day: string; stageId: string; place: string; bookingId: string }
  | { kind: 'visitToBook'; day: string; visitId: string; title: string; time: string | null };

/**
 * A way to hold a run of nights no stage holds (ADR 228), as the call that would do it: the stage before stays longer, the stage after
 * starts earlier (neither when an Akoste booking holds it), a stage is added on those nights, or the trip ends or starts there. Nothing
 * is done until a member asks for it; the arguments are those of the call, the trip's id aside.
 */
export type NightsFix =
  | {
      kind: 'extendStageBefore' | 'startStageAfterEarlier';
      checkIn: string;
      checkOut: string;
      operation: 'RescheduleStage';
      arguments: { stageId: string; checkIn: string; checkOut: string; following: 'keep' };
    }
  | {
      kind: 'addStage';
      checkIn: string;
      checkOut: string;
      operation: 'AddStage';
      arguments: { checkIn: string; checkOut: string };
    }
  | {
      kind: 'shortenTrip';
      checkIn: string;
      checkOut: string;
      operation: 'ChangeTrip';
      arguments: { from?: string; to?: string };
    };

/** How each run of nights no stage holds could be held, the first run first. */
export function fixesForNights(trip: { from: string; to: string; stages: TripStage[] }, nights: string[]): NightsFix[] {
  const runs: { checkIn: string; checkOut: string }[] = [];
  for (const night of nights) {
    const last = runs[runs.length - 1];
    if (last && last.checkOut === night) last.checkOut = addDays(night, 1);
    else runs.push({ checkIn: night, checkOut: addDays(night, 1) });
  }
  const free = (stage: TripStage | null) => (stage && !(stage.bookingId && !stage.bookingCancelled) ? stage : null);
  const fixes: NightsFix[] = [];
  for (const run of runs) {
    const before = free(stageLeftOn(trip.stages, run.checkIn));
    if (before)
      fixes.push({
        kind: 'extendStageBefore',
        ...run,
        operation: 'RescheduleStage',
        arguments: { stageId: before.id, checkIn: before.checkIn, checkOut: run.checkOut, following: 'keep' },
      });
    const after = free(trip.stages.find(stage => stage.checkIn === run.checkOut) ?? null);
    if (after)
      fixes.push({
        kind: 'startStageAfterEarlier',
        ...run,
        operation: 'RescheduleStage',
        arguments: { stageId: after.id, checkIn: run.checkIn, checkOut: after.checkOut, following: 'keep' },
      });
    fixes.push({ kind: 'addStage', ...run, operation: 'AddStage', arguments: { ...run } });
    if (run.checkOut === trip.to && run.checkIn > trip.from)
      fixes.push({ kind: 'shortenTrip', ...run, operation: 'ChangeTrip', arguments: { to: run.checkIn } });
    else if (run.checkIn === trip.from && run.checkOut < trip.to)
      fixes.push({ kind: 'shortenTrip', ...run, operation: 'ChangeTrip', arguments: { from: run.checkOut } });
  }
  return fixes;
}

/** What a stage's booking is now, as Booking states it: its status, null when it is not read. */
export type BookingStatusOf = (bookingId: string) => string | null;

/** The statuses of a booking that no longer holds its nights. */
const LOST = ['cancelled', 'declined', 'expired', 'lapsed', 'withdrawn'];

/** Where a day falls in the trip from `from` to `to`. */
export function phaseOf(trip: { from: string; to: string }, today: string): TripPhase {
  return today < trip.from ? 'before' : today > trip.to ? 'after' : 'during';
}

/** The stage whose nights hold a day: where the members sleep that night; none on the last day, or a night no stage holds. */
export function stageOfNight(stages: TripStage[], day: string): TripStage | null {
  return stages.find(stage => stage.checkIn <= day && day < stage.checkOut) ?? null;
}

/** The stage left on a day: the one whose last night was the night before. */
export function stageLeftOn(stages: TripStage[], day: string): TripStage | null {
  return stages.find(stage => stage.checkOut === day) ?? null;
}

/** The first stage that starts after a day. */
export function stageAfter(stages: TripStage[], day: string): TripStage | null {
  return [...stages].sort((a, b) => a.checkIn.localeCompare(b.checkIn)).find(stage => stage.checkIn > day) ?? null;
}

/** A day's visits, the timed ones first by their time. */
export function visitsOn(visits: TripVisit[], day: string): TripVisit[] {
  return visits.filter(visit => visit.day === day).sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'));
}

/**
 * What is left to settle from a day on (the whole trip before it starts), by day: the nights of the trip no stage holds, then for each
 * stage not over yet a booking cancelled or awaiting its host, or no booking at all when it is not booked elsewhere either, and every
 * visit from that day on still to book.
 */
export function problemsFrom(
  trip: { from: string; to: string; stages: TripStage[]; visits: TripVisit[] },
  today: string,
  statusOf: BookingStatusOf,
): TripProblem[] {
  const start = today > trip.from ? today : trip.from;
  const problems: TripProblem[] = [];

  const uncovered: string[] = [];
  for (let night = start; night < trip.to; night = addDays(night, 1))
    if (!stageOfNight(trip.stages, night)) uncovered.push(night);
  if (uncovered.length)
    problems.push({
      kind: 'nightsWithoutStage',
      day: uncovered[0],
      days: uncovered,
      fixes: fixesForNights(trip, uncovered),
    });

  for (const stage of trip.stages) {
    if (stage.checkOut <= start) continue;
    const at = { day: stage.checkIn > start ? stage.checkIn : start, stageId: stage.id, place: stage.place.name };
    const status = stage.bookingId ? statusOf(stage.bookingId) : null;
    if (stage.bookingId && (stage.bookingCancelled || (status !== null && LOST.includes(status)))) {
      if (!stage.bookedElsewhere) problems.push({ kind: 'bookingCancelled', ...at, bookingId: stage.bookingId });
    } else if (stage.bookingId && status === 'requested') {
      problems.push({ kind: 'bookingAwaitingHost', ...at, bookingId: stage.bookingId });
    } else if (!stage.bookingId && !stage.bookedElsewhere) {
      problems.push({ kind: 'stageNotBooked', ...at });
    }
  }

  for (const visit of trip.visits)
    if (visit.reservation === 'needed' && visit.day >= start)
      problems.push({ kind: 'visitToBook', day: visit.day, visitId: visit.id, title: visit.title, time: visit.time });

  return problems.sort((a, b) => a.day.localeCompare(b.day));
}
