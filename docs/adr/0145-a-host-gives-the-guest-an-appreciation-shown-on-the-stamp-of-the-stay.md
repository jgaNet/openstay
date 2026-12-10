# 145. A host gives the guest an appreciation, from a closed list, shown on the stamp of the stay

Date: 2026-12-10. **Accepted**, by the maintainer, while the first version of the passport was written. Builds on ADR 60
(the reviews of a stay, their window and their publication) and ADR 144 (the traveller's passport and its stamps).

## Context

A stamp of the passport said where and when a traveller stayed, and nothing of how. The maintainer asked that a stamp show
the city with an appreciation the host gives, "for example: Exemplary, Fun, Bon vivant", and kept the whole list proposed
to them. A word a host writes freely about a person, shown to the next hosts, is a risk: an insult, a judgement on who the
traveller is rather than on how they stayed, a word no moderation reads in time.

## Decision

- **The appreciation is part of the guest review, in Reviews.** The host, or a manager of the listing's organisation, may
  add one when they review the guest (`ReviewGuest`, `POST /bookings/{param}/guest-review`, the field `appreciation`), and
  only then: it is written once with the review and never changed, and an upheld report that removes the review removes
  it with it. It is optional.
- **It is one of a closed list of sixteen, all of them about how the stay went:** `exemplary`, `careful`, `spotless`,
  `quiet`, `follows-house-rules`, `on-time`, `great-communicator`, `easy-going`, `self-sufficient`, `warm`, `fun`,
  `bon-vivant`, `curious`, `thoughtful`, `welcome-back`, `lovely-family`. Any other value is refused by the domain
  (`UnknownAppreciation`), behind the 202 as every value is (API-BODY-SHAPE). The words a person reads (French, English)
  and the sign beside each are the screens'; the API carries the code.
  In French they are written in a neutral form, words that do not vary or that name how the stay went (Soin du logement,
  Toujours à l'heure, Plein de chaleur, Curiosité…), so that no traveller is given a gender; English needs no change.
- **It is shown on the stamp of that stay once the review is published**, as Reviews publishes it (both reviews written,
  or the window closed, ADR 60). Accounts asks Reviews through a port it owns, `StayAppreciations`, answered from Reviews'
  read model when the passport is read; Accounts keeps no copy. This is **a new relationship, Reviews → Accounts**
  (customer-supplier, owned port), declared in the context map with this record.
- **The traveller does not choose an appreciation, and does not hide one alone:** it shows with the stamps, which the
  traveller shows or hides as a whole (ADR 144). A guest review the traveller finds unfair is reported as any review.
- **The stamps are drawn to be enjoyed**: ink stamps in ten shapes (a circle, a scalloped seal, an octagon, a frame, an oval,
  a hexagon, a shield, a diamond, a visa, a triangle), each in its own ink, shape and tilt, taken from its stay so they never
  move. The appreciation is on the stamp's band, where a stamp would carry its date; the month is written small where the
  shape has room, and goes on the band when the host gave none. One drawing serves the page and the assistant's view
  (`site/ink-stamp.js`, built node by node, never from markup), inked on screen as it appears, unless the person asked for
  less motion.

## Consequences

- A host who reads a passport sees, beside the reviews, a word from each earlier host on how the traveller stayed.
- The list is a decision of OpenStay: a word added is a change to Reviews' rule and to the screens' words, never a free text.
- The published guest reviews (`GET /accounts/{param}/guest-reviews`, `get_guest_reviews`) carry the appreciation too.
