# 189. A stage's outings are proposed from DATAtourisme, and the traveller chooses

Date: 2026-12-19. **Accepted**, by the maintainer: « une api qui permettrait de connaître les soirées, fêtes ou sorties à l'endroit du
voyage et les proposer », then « commence par DATAtourisme, je veux que l'on fasse des propositions et que le voyageur choisisse » and
« cette liste pourrait être choisie comme un composant tinder »; the same day, « c'est possible de faire ça avec les endroits à
visiter également ? » (a day chosen on the card, sites and restaurants, two packs), « importer un csv à la place d'utiliser l'api
datatourisme » (both) and « est-ce que le llm peut proposer d'autres cartes s'il pense que c'est important ? » (both: in the
conversation and kept in the trip).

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
- **The places to visit are a second read, `GetStageSights`** (`GET /trips/{id}/stages/{stageId}/sights`, `get_stage_sights`), from a
  second port, `ITripSights` (DATAtourisme's `/placeOfInterest`): the sites to see within 10 km (cultural sites, natural heritage,
  parks and gardens, viewpoints, beaches, zoos, theme parks; 20 at most) and the places to eat within 3 km (restaurants, bistros,
  farm inns, cafés…; 10 at most), nearest first. Each carries the days of the stay it is open, with its hours, read from its opening
  hours (every day, without hours, when they are not known, which it says; a place closed every day of the stay is not proposed),
  and the day proposed: the first of them with no visit planned, else the first. The traveller may choose another of its days on
  the card. A place already kept as a visit, by its page or its title, is not proposed again.
- **Two packs per stage** on the trip's page, « Sorties » and « À visiter », each a deck of its own.
- **With no key, DATAtourisme's daily files.** When `DATATOURISME_API_KEY` is not set and `DATATOURISME_FILES_URL` names the dataset
  on data.gouv.fr, both ports are answered from its regional CSV files, read in a stream, kept a day, refreshed in the background and
  kept on a failure; a first read slower than 20 seconds is `TourismUnavailable` (« ask again in a minute »). The files carry no
  hours and no pictures: a place's hours are then unknown. The API is preferred when there is a key.
- **A member, or the assistant for a member, proposes visits of their own, `SuggestVisits`** (`POST /trips/{id}/suggestions`,
  `suggest_trip_visits`): each for a stage, with a reason (1 to 500 characters), and a day of that stage or none; 60 waiting at most
  (`TooManySuggestions`), a day outside its stage `SuggestionOutsideStage`, no reason `InvalidSuggestion`. They are kept in the trip,
  named for who proposed them — the assistant by the name its client gave, from the request's delegation, never from the input — and
  shown first in the stage's pack on the trip's page, to every member: those with a day among the outings, those without among the
  places to visit. A member keeps one (`KeepSuggestion`, `…/keep`, with a day when it has none: it becomes a visit) or passes it
  (`PassSuggestion`, `…/pass`: it is no longer proposed, for anyone). A stage removed takes its proposals with it.
- **In the conversation, the same cards** where the client renders views: `show_stage_outings` and `show_stage_sights` answer what the
  two reads answer, in a view that shows the stage's proposals first (read with `get_trip`) and keeps or passes each card through the
  same tools, on the person's gesture.
- **The source is credited** wherever the events are shown: « DATAtourisme, Licence Ouverte 2.0 », and the publisher of each event.

## Consequences

- DATAtourisme covers France; a stage elsewhere is answered with no event. Another source for other countries is a second adapter of
  the same port.
- DATAtourisme allows 1,000 requests an hour per key: one per opened deck, which is enough at Akoste's size; a cache is added if the
  use grows.
- The kind of visit is read from DATAtourisme's classes; a class it adds later reads as an activity until it is listed.
- The regional files weigh from a few megabytes to about 450 (Normandy); one is read for a first question about its region, and its
  outings and places are kept in memory for a day. A server that cannot afford it sets a key, or neither.
- A proposal is a fact of the trip (`VisitsSuggested`, `SuggestionKept`, `SuggestionPassed`); nobody is told of it but by the trip's
  page and the assistant, as for the rest of a trip.
