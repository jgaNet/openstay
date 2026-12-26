# 236. The home page asks three questions

Date: 2026-12-26. **Accepted**, by the maintainer, who asked that the home page put the traveller's trips and the search for
events forward while staying simple, and that what loads show a placeholder worth looking at.

## Context

The home page asked one question, where to sleep, as a sentence with blanks. Akoste also prepares trips of several stages and
finds the events and the places to visit around a place on a day (ADR 179, ADR 193), but nothing on the first screen said so:
both lived in the account, behind "Mes voyages" and "Mon calendrier". The mockup of the review (the Design canvas) drew three
tabs over the request, "Dormir", "Voyager" and "Que faire", and the headline the maintainer chose: "Un lit, une route, mille
choses à vivre. Et zéro commission."

## Decision

- **Three tabs over the request.** "Dormir" is the sentence with blanks it was; "Voyager" says a trip ("Je prépare … du … au
  …"); "Que faire" says a place and a day ("Que faire à … le … ?"). They follow ARIA's tabs: the arrows, Home and End move
  along them. Each has its examples; the stay's, written in the page's HTML, show under the first tab only.
- **A question opens the page that answers it.** No new API: a trip opens the trips with the new trip filled in
  (`trips/?name=…&from=…&to=…`), its button focused, created on the person's gesture; an outing opens the calendar, whose
  finder is filled in and looks at once (`calendar/?place=…&day=…`). Both need a signed-in person: signed out, the page sends
  to sign in and back to the same address, the question included. The trips page takes the trip off the address once read.
- **The page draws `#home-ask`.** The tabs and the three forms are React's (page.json's `mount`); the document writes the tabs
  and the first form as they will be drawn, so nothing moves when the script runs.
- **What loads shows its shape.** While the finder looks, it draws three cards shaped like the things to do it will find, a
  light passing over them (`.skeleton`, still for those who ask for less motion), and says it is looking to a screen reader.
  `.skeleton` is now drawn by the site's stylesheet, for the host's occupancy table too, which used the class unstyled.

## Consequences

- The first screen is taller by the tabs: the hero's compact layout starts at 960 px of height, not 880, so the whole horizon
  still fits a 1440×900 window.
- A visitor who is not signed in is asked to sign in after saying a trip or an outing; the question waits for them. A preview
  of the events on the home page itself would need `/activities` to answer a visitor, a decision of its own.
