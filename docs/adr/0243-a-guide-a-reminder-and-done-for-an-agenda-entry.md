# 243. A guide, a reminder and « Fait » for an agenda entry

Date: 2027-01-01. **Accepted**, by the maintainer. The maintainer asked, seeing an outing of their own agenda opened on « Aujourd'hui »:
« Je ne vois pas la possibilité de créer des guide pourquoi ? », then « Je veux pouvoir faire des guide peux importe ». The questions
were decided the same day: « Moi seul », « Il suit la sortie », and the voice, the reminder and « Fait » as well.

## Context

A visit's guide (ADR 238), its voice (ADR 240, ADR 241), a member's reminder (the storms visit-reminders and visit-reminder-push) and
« Fait » belong to a visit of a trip. Something to do kept in a person's agenda (ADR 193) is what a visit is, with the same id when it
moves into a trip and back, but it had none of them: an outing kept for a day at home could not be guided, reminded or done.

## Decision

- **A guide belongs to a visit of a trip or to an entry of an agenda.** It keeps one of the two: the trip, or the agenda's owner. An
  agenda's guide is its owner's alone: they write it, read it, remove it and follow their progress in it. It is not shared (ADR 242)
  while it is in the agenda.
- **The guide follows the entry.** An entry attached to a trip takes its guide into the trip, where the trip's members read it; a visit
  that returns to its owner's agenda, detached or with its trip deleted, takes its guide back (`VisitGuideMoved`). Each reader's
  progress (ADR 239) moves with it. A guide taken from another trip (ADR 242) stays with its trip.
- **Its own routes.** A guide of an entry is written, read and followed under `/agenda/entries/{entryId}/guide`, as a visit's is under
  its trip. The voice tells its steps the same way, and the owner is told when it is ready: `VisitGuideVoiced` carries no trip then,
  so its trip becomes optional (a new version of the published language).
- **A reminder and « Fait » on an entry.** The owner asks to be reminded of an entry with a time, 15, 30 or 60 minutes before it, and
  marks an entry done, as a member does for a visit. An entry that moves into a trip becomes the owner's reminder and done of the
  visit, and back.

## Consequences

- `VisitGuide` keeps a trip or an owner, never both; the stored guides keep their trip.
- The published language gains `VisitGuideVoiced` version 2, with `tripId` optional. Notifications reads it as before.
- The guide of a visit that came from an agenda is not removed with its deleted trip: it goes back with the visit. If the owner's
  agenda is full and the visit cannot return, its guide stays with the deleted trip, read by nobody.
