# 238. A visit's guide is an aggregate of its own, saved whole on the traveller's word

Date: 2026-12-30. **Accepted**, by the maintainer, who chose, after the Fort Vauban incident: the guide is an aggregate of its own
beside the trip; saving it needs the traveller's agreement in the conversation, not an approval page; the guide's recipe is served
by the MCP server itself; the work goes in steps, the model and its tools first (P0), then the traveller's progress and the native
widget (P1).

## Context

From ChatGPT, a traveller asked for a guide of six documented steps to the Fort Vauban of Fouras. Once the guide was shown and
agreed, the assistant tried to keep it with `change_trip_visit` and was refused `InvalidVisit`: a visit's note is at most 2,000
characters. The audit found why it reached for the note:

- the visit's guide of the earlier change, a field of the visit in the trip's JSON, had never reached production: the deployment of
  that change was skipped because the CI of `main` was red on one of its own browser tests (fixed since);
- the `trip-guide` skill lives in the Akoste plugin, which Claude installs and ChatGPT never reads: ChatGPT reads the MCP server's
  tools, its instructions and `get_akoste_guide`, and none of them said how to write or keep a guide;
- a guide as a field of its visit would be read and rewritten with the whole trip at every change of the trip, up to 30,000
  characters a visit, and could not carry a person's own place in the walk.

## Decision

- **A guide is the aggregate `VisitGuide` of the Trips context**, one per visit, in its own table (`visit_guides`), at its own
  version: a trip changed does not rewrite its guides, a guide written does not lock its trip. Its id is born in `write`. It is
  written all at once: a language, a title, an introduction, how long the walk takes, 1 to 20 steps in walking order (a title, its
  history, what to see, what to know, a narration written to be heard, minutes, a point only when it is known, the sources it
  cites) and 1 to 30 sources (an id its steps cite, a title, a publisher, an http(s) address, a type, the day it was read), 80,000
  characters in all. A step citing a source the guide lacks, and every other part out of bounds, is refused `InvalidGuide`, its
  reason naming the part. A visit's note keeps its 2,000 characters: a guide is not a note.
- **Its steps keep their ids while it is revised**: a step given its id, or the title of a step of the guide no other took, stays
  that step; any other is new. Where a traveller is in the walk (P1) survives a revision.
- **Saving is idempotent and never overwrites in silence.** `SaveVisitGuide` (`PUT /trips/{id}/visits/{visitId}/guide`,
  `save_trip_visit_guide`) writes the first guide and revises the next; the same guide sent again saves nothing and answers the
  same version. A writer passes the version it read (`expectedVersion`, 0 for none): a guide saved since is refused `GuideChanged`,
  and the store's optimistic version check (CONC-OPTIMISTIC) holds the rest. `GetVisitGuide` (`get_trip_visit_guide`) reads it all;
  `RemoveVisitGuide` (`DELETE …/guide`, `remove_trip_visit_guide`) removes it. Any member of the trip writes, reads and removes it;
  anyone else is refused `NotATripMember`.
- **A trip says only that a visit has a guide**: `get_trip` and the trip now carry, on each visit, `guide` — its id, language, title,
  number of steps, minutes and version — or null; never its text.
- **It goes with its visit**: a visit removed, or its trip deleted, removes its guide (policies on `VisitRemoved` and `TripDeleted`).
- **No approval page.** Akoste's approvals (ADR 100, ADR 119) are for what engages a person — paying, booking, publishing, refunding.
  A guide engages nothing: like a message to a host, it is shown to the person and saved once they agree in the conversation. The
  tool's description and the guide say so; the server cannot see the conversation, and does not pretend to.
- **The recipe is served by the MCP server**: a topic `guides` of `get_akoste_guide`, named in the server's instructions and in the
  save tool's description — where to search, to keep only what a page opened says, two sources for a key fact, legends said as
  such, no hours or prices given as certain, steps in walking order, a narration written to be heard, never a made-up point or
  address, shown before it is saved, never in a note. The plugin's skill says the same for Claude. The server checks a source's
  shape, never its content: a valid address is not a checked fact, and nothing the server says claims otherwise.
- **The guide of the earlier change moves** by a dated migration (ADR 209): a visit's `guide` field becomes a guide of its own
  (its steps telling their text, its sources `s1`, `s2`… cited by every step, French), and the field leaves the visit.

## Consequences

- The incident's path — research, show, agree, save — is one call that either saves the whole guide or names what to fix.
- The web player reads a guide when its visit's bubble opens, once per version, instead of carrying every guide with the trip.
- P1, in a later change: each traveller's own progress in a guide (an aggregate per account and visit, private to them), the
  native MCP widget, and resuming a walk. Translation, a map of the steps, variants and a public library of guides are not decided.
