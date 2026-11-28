# 66. A moderation case is kept per subject, and closing one report closes the subject's open reports

## Context

Request 64 (`conventions/storms/moderation-queue.yaml`): administrators read every open report, oldest first, and close each one,
dismissed or upheld, with a note of 1 to 500 characters. A closed report cannot be closed again, and two administrators closing the
same report at once leave exactly one closing. Closing one report closes every open report of the same subject, the same way and with
the same note: a subject is decided once.

Until now a report of a message or of a review was a `Report`, one aggregate per report (ADR 58, ADR 63), and the reports of a listing
were the case of the listing, one aggregate per listing that holds its reports (ADR 65). A per-report aggregate cannot hold "one
decision per subject", and two places for one kind of thing would drift.

## Decision

- **The case is per subject.** `ModerationCase` (`src/Contexts/Moderation/Domain/ModerationCase/`) is the case of one subject: a message,
  a published review or a listing, named by its kind and its id. It holds the reports made of that subject, each with its own id: a
  message's and a review's report keeps the id Messaging or Reviews born for it (ADR 58, ADR 63), a listing's is born in the case (ADR 65).
  The `Report` aggregate is gone; a report is an entry of its case.
- **Closing closes the subject.** The behaviours `dismiss()` and `uphold()` close the report asked for and every other open report of
  the case in one step, with the same note, the same closer and time, and record `ReportDismissed` or `ReportUpheld` respectively, with
  the ids they closed. A report already closed is refused as `ReportAlreadyClosed`; a note outside 1 to 500 characters as
  `InvalidClosingNote`, and the note is checked before the state, as a listing's reason is.
- **A later report on a closed subject is open.** A report added to a case is open, whatever the case has closed before: only the
  reports closed are closed. A listing still keeps one open report per account (ADR 65).
- **One decision, one winner.** The case is saved at the version it was read at (`UPDATE ... WHERE version = ?`, or an insert of a new
  case that conflicts on its subject). Two administrators closing one report: the first saves; the second is re-run on what the first
  wrote by the command handler (ADR 25), finds the report closed, and is refused. A reaction that keeps a report another context
  announced re-reads the case the same way, up to three attempts, so no report is lost to a race.
- **Who closes is Accounts' answer.** The close commands `DismissReport` and `UpholdReport` check the administrators through the port
  `IAdministrators` in `guard()`, and a caller who is not one is refused as `NotAllowed`, answered `403`. The queue and the reading of a
  report check it in their queries, as before. Upholding does nothing to the subject: that is request 65's.
- **The routes.** `GET /v1/admin/reports` lists the open reports, oldest first; `POST /v1/admin/reports/{id}/dismiss` and `.../uphold`
  take `{ note }`, are awaited, and answer `200 { id, status }`; `GET /v1/admin/reports/{id}` reads any report, open or closed. The shapes
  are request 64's.
- **Storage.** Two new tables, `moderation_subject_cases` (one row per subject, unique) and `moderation_case_reports` (one row per report,
  with its close). The earlier tables stay, and their rows are copied into the new ones once by an idempotent `INSERT ... ON CONFLICT DO
  NOTHING` declared with the schema: a listing's case keeps its id, and an earlier message's or review's case is named
  `earlier:<kind>:<subject id>`, the same way each time, so reports made before this change stay open in the queue.

## Consequences

- No new context and no new relationship: Moderation keeps its links (Messaging, Reviews and Listings announce or answer through the
  ports and events ADR 58, 63 and 65 declared; Accounts answers the administrators, ADR 58). The domain map's wording of the case changes.
- The answer of `GET /v1/admin/reports/{id}` changes: `subjectId` for `messageId`, `reviewId` and `listingId`, `createdAt` for
  `reportedAt`, the status in lower case, and `note`, `closedBy` and `closedAt`. A review report no longer keeps its `reviewKind`,
  `bookingId` or author in Moderation: the queue does not need them; a later feature that needs them reads the review from Reviews.
- A closing is one aggregate and one rule. Changing what closing means for a subject is a change in the case alone.
