# 242. A visit's guide is shared with the travellers who keep the same card

Date: 2026-12-30. **Accepted**, by the maintainer. The maintainer asked: « pour les futures personnes qui choisissent la carte on peut
garder la visite ? Ainsi ils pourront choisir de télécharger la visite déjà créée », then « il peut avoir plusieurs guides, qui peuvent
être notés ». The questions of the storm `shared-visit-guides` were decided the same day.

## Context

A visit's guide (ADR 238) is written by an assistant, from sources it reads, and its steps are then said by the server's voice
(ADR 240). Writing one takes time. Until now it was read only by the members of its trip: a traveller who keeps the same place's card
later has a guide written again, from the same sources, and its steps said again. A visit kept from a card did not even keep which card
it came from.

## Decision

- **The card is the place.** A visit kept from a card keeps that card's id as its source. A guide written for it keeps the same source.
  A visit written by hand, or kept before this decision, has no source: its guide is offered to nobody, and it is offered none.
- **Shared by its author, never by default.** A guide stays private to its trip until the member who wrote it shares it
  (`ShareVisitGuide`). They can stop at any time (`UnshareVisitGuide`). A guide without a source cannot be shared.
- **Offered to a visit that has no guide.** A visit with a source and no guide of its own is offered the guides shared for the same
  card by other trips, the best rated first (`GetSharedGuides`). A traveller sees each guide's title, language, length, whether it is
  voiced, its author's first name, its average rating and its number of ratings: never the author's trip nor its dates.
- **Taken, not copied.** A visit takes one guide (`TakeSharedGuide`) and follows it: the author's revisions and sounds reach it. A
  visit has either its own guide or one it took, never both; it leaves a taken guide (`LeaveSharedGuide`) before having its own or
  another. Where each member is in the guide stays theirs (ADR 239).
- **Kept by those who took it.** Stopping sharing only keeps new travellers from taking a guide. A guide its author removes while
  someone follows it leaves its own visit, stops being shared, keeps its sounds and stays to be read by those who took it.
- **Rated by those who took it.** A member of a trip whose visit follows a guide rates it from 1 to 5 stars (`RateSharedGuide`), once
  per person, and can change their rating. There is no comment, so there is nothing to moderate.

## Consequences

- A trip's visit keeps `sourceId`; a guide keeps `sourceId`, `sharedAt` and `retiredAt`. A visit keeps one live guide; a retired one
  no longer counts.
- Two new aggregates of Trips: `TakenGuide`, a visit following a guide, and `GuideRating`, a person's stars for a guide.
- The assistant, before writing a guide, asks for the shared guides of the visit and offers to take one.
