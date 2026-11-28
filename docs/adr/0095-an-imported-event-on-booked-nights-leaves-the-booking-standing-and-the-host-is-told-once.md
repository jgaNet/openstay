# 95. An imported event on booked nights leaves the booking standing, and the host is told once

Date: 2026-11-13. Feature 97 (import conflicts). The storm (`conventions/storms/import-conflicts.yaml`) decided its hot spot before the run:
Notifications tells the host, on Booking's `CalendarConflictFound` (V11), once per event and booking, and the notice carries the host's
language. No context and no relationship between contexts is new: the link Booking → Notifications already exists, and it carries one more
contract.

## Context

A host who links an outside calendar may be sold a night twice: the other site sells a night OpenStay already sold. The booking made here
must stand, the event blocks nothing on the nights they share, and the host must hear of it at once, once, however the event moves.

## Decision

- **A conflict is a fact the sweep recognises, not a state the booking changes.** At each sweep, after the nights follow the fetched events,
  `ListingCalendar` recognises each event of an outside calendar, as its last successful fetch read it, that shares a night with a confirmed
  booking of the listing. Nothing about the booking changes: the event blocks nothing on the nights they share (the calendar already kept
  them back from the imported nights), and blocks its other nights as before.
- **Listed as they are now.** `GET /listings/{id}/calendar-conflicts` answers each recognised conflict whose booking is still confirmed on a
  night its event runs over, in the order of the booking's check-in, then UID. A cancelled, lapsed or moved booking leaves the list at once; an
  event that moved or went, or a calendar unlinked, leaves it from the sweep that saw it, and unlinking ends it at once. A request accepted
  after the last sweep is one from the next sweep, as the product says.
- **Announced once, ever.** The first time a conflict is recognised, the calendar records `CalendarConflictFound` with an identity of its
  own, born in the aggregate and kept with the calendar for the key (the calendar's address, the event's UID, the booking). The key is never
  recorded again: not when the event moves, not when it leaves the booking's nights and comes back, not on a second sweep, not after a restart,
  not from a second server (the calendar's version check makes the second run re-decide on what the first wrote). Unlinking does not forget
  the key.
- **Told through the outbox.** `CalendarConflictFound` is a domain event; its handler publishes the integration event
  `CalendarConflictFoundIntegrationEvent` (shared kernel, `BookingIntegrationEvents.ts`) in Booking's words: the id, the booking, the listing,
  the host, the calendar's address, the UID, and the event's first night and the day after its last. Notifications sends the notice, keeps the
  id, and reads the host's language from Accounts.

## Consequences

- The calendar gains three tables: `outside_calendar_events` (each address's events, written with the calendar), `calendar_conflicts` (the
  conflicts the last sweep recognised, written with the calendar) and `announced_conflicts` (written once a key, never removed).
- The calendar's address is in the domain event and the integration event, because the notice carries it: the calendar's address is a secret
  of the host's, and the notice is the one place it is sent, to the host's own service.
- A booking that takes nights a cancelled booking freed, before the next sweep, is a conflict like any other: the freed nights were free to take.
- A request's nights stay held, and a conflict waits for the next sweep, as the product says; the list may therefore lag a new acceptance by one
  sweep, which the product asks for.
