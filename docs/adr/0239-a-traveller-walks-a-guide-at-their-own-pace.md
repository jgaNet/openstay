# 239. A traveller walks a visit's guide at their own pace, and the assistant shows it as a player

Date: 2026-12-30. **Accepted**, by the maintainer, as the second step (P1) of the work ADR 238 began: each traveller's own progress
in a guide, the native widget of the assistant drawn from the mockup the maintainer gave (a guide's photo, its time and steps, « Votre
progression 2 sur 6 », the steps checked, the next one marked, a narration bar at 1×), and a walk resumed where it was left.

## Context

ADR 238 made a visit's guide a thing of its own, the same for every member of the trip. A guide is walked, though, and two companions
do not walk it at the same pace: one is at the ramparts while the other is still in the keep. Where each is belongs to them, must
survive a revision of the guide, and must reach the assistant, which is asked « où j'en suis ? » and « la suite ».

## Decision

- **A traveller's progress is the aggregate `GuideProgress` of the Trips context**, one per traveller and visit (unique together in its
  table), private to them: the step they are at, the steps they finished, when they started and finished. It names steps by the ids
  ADR 238 keeps through a revision, and is read against the guide's steps as they are now: a step a revision removed no longer counts,
  a step it added is left to do. It records nothing until they act.
- **Three commands, each a gesture of theirs**: `StartVisitGuide` (`POST …/guide/start`, `start_trip_visit_guide`) starts or resumes
  — at the step named, else where they were, else at the first not finished; `CompleteVisitGuideStep` (`POST …/guide/complete-step`,
  `complete_trip_visit_guide_step`) finishes a step and moves them to the next not finished; `ResetVisitGuideProgress`
  (`POST …/guide/reset`, `reset_trip_visit_guide_progress`) sets theirs back to nothing. Each is idempotent, answers the guide with
  their progress, and is refused `UnknownGuideStep` for a step the guide does not have, `NotFound` when the visit has no guide and
  `NotATripMember` to anyone else. None engages anything, so none runs on an approval page (ADR 238).
- **Finishing a guide is not finishing the visit**: the last step finished finishes the guide (`VisitGuideCompleted`), and a visit is
  still marked done by a member's own gesture.
- **What is read**: `GetVisitGuide` answers, beside the guide, the reader's `progress`; a trip's summary of each visit's guide says how
  many steps the reader finished (`completedSteps`). Never a companion's.
- **The native widget** `show_trip_visit_guide` (a view of `GetVisitGuide`, ADR 135): the guide's title, time and steps, the reader's
  progress as a bar and « n sur N », the steps in walking order — finished, the one they are at marked « Prochaine étape », still to
  come — the step opened with its history, what to see and know and its sources, a button to finish it, and a narration bar reading the
  step aloud with the device's voice at a chosen speed. Its gestures are the three commands, called through the host.
- **The web player** in « Aujourd'hui » opens at the step the reader is at, says « n sur N terminées » and finishes a step with one
  gesture.
- **A guide removed forgets every traveller's progress in it** (a policy on `VisitGuideRemoved`).

## Consequences

- A walk interrupted is resumed where it was left, in the conversation or on the page, by each companion on their own.
- Not decided: offline listening, a map of the steps, translations of a guide, variants (for children, a short tour) and a public
  library of guides.
