# 228. A stage is moved in one call, and the trip follows as asked

Date: 2026-12-23. **Accepted**, by the maintainer, who chose the strategies, the idempotence by target dates and the visits that
follow for the MCP trip audit's PR 23 (« Au choix, 4 stratégies », « Par dates cibles », « Suivent si demandé »).

## Context

A trip planned from ChatGPT (the audit « Akoste — Audit fonctionnel MCP et améliorations ») had to move its middle stage by a day.
`ChangeStage` moves one stage and refuses any overlap, so the assistant moved the last stage first, then the middle one, then the
trip's days, then each visit: five calls, each of which could be refused after the ones before had run, leaving the trip half moved.
`GetTripNow` named the nights no stage held, and said nothing of how to hold them.

## Decision

- **One command, `RescheduleStage`** (`POST /trips/{id}/stages/{stageId}/reschedule`, tool `reschedule_trip_stage`), names the
  dates the stage is to have (`checkIn`, and `checkOut` or as many nights as it has) and what the rest of the trip does:
  - `following`: `keep` (the default; the other stages stay, a move onto one is refused `StagesOverlap`), `shift` (every stage after
    it moves by as much as its departure moved) or `adjust` (the stage before ends on its new arrival, the stage after starts on its
    new departure, when they touched it or would overlap it; one left with no night is refused `StageTooShort`, a new rule);
  - `extendTrip`: the trip's days widen to hold every stage; without it a stage outside them is refused `StageOutsideTrip`, and the
    trip still lasts at most 60 days (`TripTooLong`);
  - `moveVisits`, true unless said otherwise: the visits of every moved stage's nights move as far as its arrival moved; otherwise
    they keep their day, and one then outside the trip is refused `VisitOutsideTrip`.
- **The trip decides it whole, in one transaction.** `Trip.rescheduleStage` runs one pure rule, `planStageMove`, and changes its
  days, stages and visits only when the whole plan holds; it records one `StageRescheduled` with what moved. A refusal moves nothing.
- **A live Akoste booking never moves.** A stage it holds, or any stage the move would move, is refused `BookingDatesDiffer`: a
  booking's dates change only through Booking (`change_booking_dates`), and the stage follows it (ADR 179).
- **Idempotent by its dates.** The call names where the stage is to be, never a number of days, so asked again the stage is
  already there, nothing moves and nothing is recorded. No key is stored; the tool says `idempotent`.
- **The preview is the move.** `PreviewStageMove` (`GET …/reschedule/preview`, tool `preview_stage_move`) runs the same
  `planStageMove` on the trip as it is kept and answers its days, its stages, each stage and visit moved from and to, or
  `possible: false` with the rule that would refuse it. It changes nothing; the same trip and input give the move's own plan.
- **Nights no stage holds say how to hold them.** The `nightsWithoutStage` problem of `GetTripNow` carries `fixes`, for each run
  of such nights: the stage before stays longer or the stage after starts earlier (`RescheduleStage`, never one an Akoste booking
  holds), a stage is added there (`AddStage`), or the trip ends or starts there (`ChangeTrip`), each with its arguments. Nothing is
  done until a member asks.

## Consequences

- An assistant moves a stage in one call, after showing the preview, and cannot leave a trip half moved.
- `ChangeStage` keeps moving one stage alone; `RescheduleStage` is the call for a move that carries the rest of the trip.
- A move that would touch a booked stage is refused rather than half done; the person changes the booking first.
- Storm: [`reschedule-a-stage`](../../conventions/storms/reschedule-a-stage.yaml).
