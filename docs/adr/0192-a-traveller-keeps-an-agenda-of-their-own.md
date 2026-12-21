# 192. A traveller keeps an agenda of their own, beside their trips

Date: 2026-12-21. **Accepted**, by the maintainer, after a storm of the personal calendar (« Akoste : calendrier personnel
indépendant des voyages »): « Dans Trips », « Liées, sans migration », « Tout jusqu'à P2 ».

## Context

Everything a traveller could plan lived in a trip (ADR 179): to keep a concert or a museum for Saturday, they first had to create a
trip, its dates and a stage. A person who only wants to find something to do near them, or keep an outing before any trip exists,
had nowhere to put it. The events and the places to visit could only be asked for around a stage (ADR 189).

## Decision

- **Trips holds a second aggregate, the Agenda**: one per account, opened with the first thing kept in it, never a trip. Its entries
  are what a visit is (title, kind, day, optional time and duration, place, note, link, whether it needs booking) and where each was
  found (source and the source's id). It refuses an entry already there (`DuplicateAgendaEntry`: the same source's id on the same
  day, or the same title the same day at the same time) and a 501st entry (`TooManyAgendaEntries`); two entries at the same time are
  not refused, they are shown as overlapping. The context's language becomes a traveller's plans: a trip with a group, an agenda of
  one's own.
- **Nothing moves out of a trip.** The agenda shows, read-only, the stages and the visits of the trips its owner belongs to beside its
  own entries (`GET /agenda`). **Attaching** an entry to a trip (`POST /agenda/entries/{id}/attach`) moves it into the trip as a
  visit with the same id, shared with the group; **detaching** a visit (`POST /trips/{id}/visits/{visitId}/detach`) brings it back
  to the agenda of the member who detaches it, with the same id. Both aggregates are saved in one transaction: the thing is in one
  place at a time. A trip deleted returns the visits that came from an agenda to the agenda of the member who attached them.
- **Things to do are searched without a trip** (`GET /activities`, a point, a place's name and days): the same events and places to
  visit as a stage's (ADR 189), from the same ports and with the same refusals, each with a picture when its source gave none (ADR
  190); what the person's calendar already keeps is not proposed again.
- **One secret iCalendar link per agenda** (`GET /agenda/calendar-link`, renewed with `POST /agenda/calendar-link/renew`,
  read at `GET /agenda-calendars/{secret}.ics`): the entries and the stages and visits of the person's trips. A trip's own links stay.
- **The assistant** keeps, shows, changes, removes, attaches and detaches with tools of its own (`search_activities`,
  `show_activity_search`, `add_calendar_entry`, `get_my_calendar`, `show_my_calendar`, `update_calendar_entry`,
  `remove_calendar_entry`, `attach_calendar_entry_to_trip`, `detach_calendar_entry_from_trip`), without an approval page, as for a
  trip's visits; a view shows the search as cards to keep and the calendar by list, week and month. The site has a Calendar page.

## Consequences

- A person who never creates a trip still has a calendar; a trip's existing tools, routes and data are unchanged.
- The owner of an entry is always the signed-in caller: no route takes an owner.
- An entry attached to a trip is the group's: any member changes or removes it there, as any visit.
