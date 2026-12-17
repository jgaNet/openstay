# 168. An event is an experience with dated occurrences, and an occurrence carries its capacity

## Context

The brief distinguishes activities, events, points of interest and local experiences, and asks to separate the definition of
an experience, its dated occurrence, the bookable slot, its availability and its capacity. Four aggregates for four words
would share one life (draft, published, unpublished, archived) and one author.

## Decision

- **One aggregate, `Experience`, in Experiences**: title, multilingual description, category, tags, photos, location (with its
  time zone), organiser (an account or an organisation), duration, prices in minor units and currency, age and accessibility
  restrictions, languages, cancellation policy, provenance, last verification and **access mode**: `free`, `external` (a link
  to a booking elsewhere), `akoste` (booked through Tickets), `invitation`. A point of interest is an experience in free access
  with no occurrence; an event is an experience whose occurrences are dated.
- **`ExperienceOccurrence`**, an aggregate of its own: a start and an end in the time zone of the place, a status
  (`scheduled`, `cancelled`), the capacity its organiser declares; Tickets counts what is held and sold against it (ADR 170). A recurring schedule is expanded into occurrences over a bounded horizon, with its
  exceptions and closures; it is never stored as a rule the readers must evaluate.
- **A referenced experience is not bookable, a bookable one is not available, a selected one is not booked**: only the access
  mode `akoste` opens a slot in Tickets, and only Tickets says what is left.
- Publication follows a checklist, as a listing's does, and a published experience and its photos go through Moderation.

## Consequences

- Multi-day, multi-session events are several occurrences of one experience; ticket categories and zones are Tickets' and
  Access' business, not the catalogue's.
- An occurrence cancelled is a fact other contexts react to (tickets cancelled, trip items marked, people told).
