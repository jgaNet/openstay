# 169. Discovery lives in Trips, a vote engages nothing, and ranking is deterministic and explained

## Context

The brief asks for a swipe discovery widget, persistent discovery sessions, collective matches between participants, and a
recommendation engine that is deterministic, explainable and does not depend on a language model.

## Decision

- **`DiscoverySession`, in Trips**: one voter, an origin (a place, a trip, a stay), filters, a cursor and the votes
  (`liked`, `dismissed`, `priority`). The last vote can be undone. A session tied to a trip feeds the trip's matches.
- **A vote engages nothing**: it books no place, takes no payment, issues no right. It crosses no transactional boundary.
- **Ranking is a pure domain service**: hard constraints (dates, opening, age, capacity known, budget ceiling) filter; soft
  criteria (distance, preferences, diversity, freshness) order; each card carries the reasons it was ranked for. Paid
  experiences are never favoured. Travel time, weather and any model sit behind ports named for what they decide
  (DOMAIN-NON-DETERMINISM); their answer is a value the ranking may ignore.
- **Group matches are a query** over the participants' votes, under the trip's decision strategy (unanimity, majority,
  threshold); individual votes are private to their voter unless the trip says otherwise.
- The widget votes directly from the view where the client allows it, without a new turn of the conversation.

## Consequences

- Discovery needs a signed-in account (ADR 167).
- No vote, preference or match is used to infer a sensitive characteristic of a person.
