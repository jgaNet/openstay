# 189. A stage's outings are proposed from DATAtourisme, and the traveller chooses

Date: 2026-12-19. **Accepted**, by the maintainer: « une api qui permettrait de connaître les soirées, fêtes ou sorties à l'endroit du
voyage et les proposer », then « commence par DATAtourisme, je veux que l'on fasse des propositions et que le voyageur choisisse » and
« cette liste pourrait être choisie comme un composant tinder ».

## Context

A trip's stages say where the group sleeps, and its visits what it does (ADR 179). What is on where the group is — a festival, a
concert, a night market, a show — is not something Akoste knows: it is an outside system's. DATAtourisme, France's open tourism data,
publishes the « fêtes et manifestations » of the tourist offices with their dates, their point, a summary, a picture and a page, under
the Licence Ouverte 2.0, through an API with a free key.

## Decision

- **The outings around a stage are a read of Trips, `GetStageEvents`** (`GET /trips/{id}/stages/{stageId}/events`,
  `get_stage_events`), for a member: the events within 15 km of the stage's place whose period meets its days, from today on (the
  one clock) to its check-out; soonest first, then by time, then by distance; at most 30. Each carries the `kind` of visit it would
  become (a concert is culture, a market shopping, a tasting a meal…, an activity otherwise) and the `day` it would be kept on (its
  first day within the stay). An event the trip already keeps on one of those days, by its page or its title, is not proposed again.
- **Nothing is kept by the read.** A proposal the traveller keeps becomes a visit through the existing `AddVisits`; one they pass is
  only skipped. There is no « passed » state to store: asked again, the read proposes what is still not kept.
- **The events come from a port Trips owns, `ITripEvents`**, answered by DATAtourisme's API (`/entertainmentAndEvent`, at
  `DATATOURISME_URL`, `https://api.datatourisme.fr/v1` by default) with the key `DATATOURISME_API_KEY`, a secret kept in
  `akoste-secrets`, never in the configuration. Asked with a timeout of eight seconds, one page of 100. Its texts are read whatever
  their shape (a string, a text per language, a list); only http(s) pictures and pages are kept.
- **A missing source is a refusal at once, never a 5xx**: no key is `TourismNotConfigured`, a source that fails is
  `TourismUnavailable`, a stage with no point `StageNotLocated` (400, named); a member who is not one is `NotATripMember` (403).
- **The traveller chooses.** The trip's page opens the proposals of a located stage as a deck of cards, one at a time: swiped right
  (or the → key, or the button) it is kept, left (←) it is passed; at the end, what was kept shows on its day. The assistant proposes a
  few with its reasons and keeps only the ones the person chooses, with `add_trip_visits`.
- **The source is credited** wherever the events are shown: « DATAtourisme, Licence Ouverte 2.0 », and the publisher of each event.

## Consequences

- DATAtourisme covers France; a stage elsewhere is answered with no event. Another source for other countries is a second adapter of
  the same port.
- DATAtourisme allows 1,000 requests an hour per key: one per opened deck, which is enough at Akoste's size; a cache is added if the
  use grows.
- The kind of visit is read from DATAtourisme's classes; a class it adds later reads as an activity until it is listed.
