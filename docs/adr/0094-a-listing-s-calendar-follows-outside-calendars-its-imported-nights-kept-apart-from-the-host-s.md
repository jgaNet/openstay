# 94. A listing's calendar follows outside calendars, its imported nights kept apart from the host's

Date: 2026-11-13. Feature 96 (calendar import). The storm (`conventions/storms/calendar-import.yaml`) decided its two hot spots before the run:
Booking owns the imported nights, and fetches the outside calendars through a port it owns, whose answer is a plain value the calendar reads
and may refuse; and the imported nights are kept apart from the host's own blocks. No context and no relationship between contexts is new: the
link Accounts → Booking (`Collaborators`) already answers who manages and who reads a listing's organisation.

## Context

A host who lets a place on other sites wants the nights booked there blocked here. The other sites publish an iCalendar file at an address;
OpenStay must read it at each sweep, block the nights its events hold, follow them as they move or go, and never take a night from a booking,
a hold or the host.

## Decision

- **The outside calendars belong to the listing's calendar.** `ListingCalendar` keeps, in the order given, up to 10 addresses
  (`OutsideCalendarUrls`: `http://` or `https://`, an address given twice kept once), each with its last fetch, its last successful one, and
  the nights its events block. `LinkOutsideCalendars` (`PUT /listings/{id}/imported-calendars`) replaces the list, for the host or a manager of
  its organisation, records `OutsideCalendarsLinked` (how many, never the addresses: an outside calendar's address is often a secret), and
  frees at once the nights only a removed address blocked. `GetImportedCalendars` answers the list to the host and every member of the
  organisation.
- **The fetch is behind a port; the reading is the domain's.** `IOutsideCalendars.nightsHeldAt(url)` answers the body of a `2xx` given
  within 10 seconds, or null (`HttpOutsideCalendars`). The calendar reads the events from it (`readOutsideCalendar`: `UID`,
  `DTSTART;VALUE=DATE`, `DTEND;VALUE=DATE`, nothing else) and refuses a body that is not a calendar: a fetch that failed, or that read no
  calendar, changes only the time of the last fetch.
- **The sweep is a command nobody sends.** `SyncOutsideCalendars` runs with the other jobs; it reads the calendars that follow an address,
  fetches every address at once *before* its transaction opens (the process has one connection whose write turn would otherwise
  be held while an outside calendar takes up to 10 seconds), then reads the calendars afresh in the transaction, hands each answer to its calendar, and saves them in one transaction. A second server's run that wrote first
  is a conflict, and this run is re-decided on what it wrote (CONC-OPTIMISTIC), so two servers end where one would; a second run on the same
  answer changes no night and records nothing.
- **The imported nights are a set apart.** Each address keeps the nights its events block, from today on and up to three years ahead, without
  the nights a booking or a hold has at the time. A night is blocked by import while any address's set holds it; `ImportedNightsBlocked` and
  `ImportedNightsReleased` record the nights that enter and leave that union. The host's blocks are untouched by an import, and the host's
  unblock touches nothing else; the calendar reads a night as unavailable when either blocks it, and answers `source: import` when an import
  does.
- **Not exported again.** The imported nights are stored in their own table (`imported_nights`), which the calendar export does not read.

## Consequences

- The calendars gain two tables, `outside_calendars` and `imported_nights`; no existing row changes.
- The repository answers one fact about the collection, the listings that follow an outside calendar, for the sweep.
- A night an event holds that a booking or a hold had at the fetch stays free of the import until the next successful fetch after it is
  freed.
- An event reaching further than three years from today blocks only the nights up to then: the horizon keeps one event from writing an
  unbounded number of nights.
