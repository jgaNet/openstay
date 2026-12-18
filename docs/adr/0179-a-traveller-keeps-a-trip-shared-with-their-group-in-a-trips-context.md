# 179. A traveller keeps a trip, shared with their group, in a Trips context

Date: 2026-12-18. **Accepted**, by the maintainer, in the event-storming session of 18 December 2026 (storm `trips`). Extends
ADR 171, whose road trip (`plan_road_trip`) is a reading that keeps nothing and says that "keeping a trip, to come back to it, would be a context's".

## Context

The maintainer asked for the places to visit during a stay or a road trip to be added to the calendar, by the person on the site or
by the assistant, in a format both write the same way. A road trip planned by `plan_road_trip` is forgotten when the conversation
ends; a booking holds nights, not the days around them. A trip is also the group's: the people who travel together prepare it
together. And a trip exists before any booking, or with nights booked elsewhere: it cannot be a part of Booking, whose language is
nights, requests and stays, nor of Accounts.

## Decision

- **A new context, Trips**, in a supporting subdomain of its own, *Trips*. Its aggregate is the `Trip`: a name, its stages (a place,
  an arrival and a departure, optionally a booking of the traveller's), its visits (a title, a day, an optional time and duration,
  a place by name with optional coordinates, a note, a link), its members and its invitation. A trip may hold no booking at all.
- **Shared by a link.** The member who created the trip owns it; the invitation is a secret link, and whoever opens it signed in
  joins. Every member adds and changes stages and visits; only the owner removes a member, renews the invitation or deletes the
  trip. Each member has a calendar link of their own (iCalendar), which stops answering once they leave or are removed.
- **A stage follows its booking without erasing anything.** A booking is attached only by its own traveller. When Booking says a
  booking was cancelled, the stage stays, marked so, with its visits; when it says its dates changed, the stage takes the new dates
  and visits outside them stay, shown as outside the stage.
- **One word: the trip.** A stay is a trip of one stage, several places in turn a trip of several; there is no road trip beside it,
  on the site or in the assistant. The assistant's `plan_road_trip` becomes `plan_trip`: it plans a trip of one stage or more, keeps
  nothing (ADR 171), and answers the trip ready to keep (`keep`, the stages `create_trip` takes), which the assistant keeps once
  the person agrees; its view is the trip's, its visits on their days. `plan_trip`, given a trip, searches for its stages that have
  no booking yet. (Revised by the maintainer after the first review, the same day: "on parlera que de trip".)
- **A booking made for a stage attaches itself.** When Booking says a booking was requested or confirmed, the first stage of a trip
  of the traveller's with the same dates and no booking takes it.
- **Limits**: a name of 1 to 120 characters, at most 60 days, stages of a night or more that do not overlap, at most 20 stages, 300
  visits and 20 members; a visit's day within the trip, its title 1 to 120 characters, its note at most 2,000, its link http(s).
- **The assistant adds visits on the person's word in the conversation.** Nothing in a trip moves money or commits anyone else:
  no approval page (ADR 135's approvals are for what engages). A trip planned by `plan_trip` is kept in one call, its stages
  with it. What the assistant says of a place is its own advice, never Akoste's data.
- **Nobody is told of a change, for now**: a trip shows who added what.
- **Relationships** (CTX-MAP-DECLARED), planned until the code carries them:
  - Booking → Trips, over a port Trips owns (`TripBookings`): a booking of the caller's, its listing's title, its dates and status.
  - Booking → Trips, over integration events (`BookingRequested`, `BookingConfirmed`, `BookingCancelled`, `BookingDatesChanged`), consumed by anti-corruption handlers.
  - Listings → Trips, over the same port (`TripBookings`): the booked listing's title.
  - Accounts → Trips, over a port Trips owns (`TripMembers`): the name a member is shown by.

## Consequences

- A trip is kept, shared, and followed in the person's own calendar, with its visits beside its nights.
- Trips reads Booking and Accounts and is read by nobody: a feature that later needs a trip elsewhere (a notice, a suggestion
  from the host's local tips) is a new relationship, decided then.
