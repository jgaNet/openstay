# 245. The walk mode

Date: 2027-01-01. **Accepted**, by the maintainer, as an experiment: « Je voudrais pouvoir avoir un mode balade. C'est un mix entre
radio, navigation et audio guide. Une personne pourrait se balader en ville avec de la musique, quand elle passe devant un bâtiment ou
un lieu historique l'audioguide se lance et lui donne ensuite une indication pour voir un autre bâtiment qu'elle peut suivre ou non. »
Decided the same day: Spotify inside Akoste with a radio as the fallback; the places Akoste knows and the trip's guided visits; 50
metres, then a direction; reserved to chosen accounts.

## Context

Akoste knows the sites around a point (ADR 189, a tourism source behind `ITripSights`, each with its point and a summary) and the
guides of a trip's visits, told by Akoste's voice (ADR 238, ADR 240). A reservation of a feature to chosen accounts exists (ADR 223),
but no feature has used it yet.

## Decision

- **A walk is the device's.** The page follows the position while it is shown, keeps the screen awake, and keeps on the device which
  places were heard on this walk. Nothing of the walk is stored by Akoste; the position is sent only to ask for the places around.
- **The pocket mode.** A browser gives no position to a page the screen no longer shows, so the screen stays on; the pocket mode turns
  it black (black pixels are off on most phones' screens), shows dimly the place told or the next one and its arrow, and takes no
  tap: a finger held on it for a moment unlocks it (the owner, 2 January 2027). An installed application that follows the position
  with the screen off is left for later: it would ask for the position at all times and go through the stores.
- **The places around:** `GET /walks/places?lat=&lng=` answers the sites Akoste knows within a kilometre and a half of the point,
  each with its point and its summary, in the reader's language. The trip's visits with a guide come from the trip the page already
  reads.
- **Within 50 metres** (25 since ADR 247, the owner's choice of 2 January 2027) of a place not heard yet, the music pauses (Spotify) or is turned down (the radio), the place is told, then the
  music comes back. At the end the page says the direction and the distance of the nearest place not heard yet, with an arrow; the
  walker follows it or not. At a visit with a guide, once its introduction is told, its whole guide is offered on the spot (since 2 January
  2027, the maintainer: « proposer le lancement du guide à l'arrivée sur place »): the guide's own player, with « Pas maintenant »;
  played, the music pauses. In pocket mode a second button, held like the unlock, tells it whole, step after step (the
  maintainer: « sur le mode poche mettre la possibilité de lire le guide si on veut »), and the music comes back after it.
- **The music:** a Spotify player embedded in the page, paused and resumed by the page; a public radio played by the page as the
  fallback, for a walker not signed in to Spotify in that browser (who would hear excerpts only). Akoste never holds a Spotify
  account. Since 2 January 2027 the radio comes first, chosen when the page opens, and Spotify second (the maintainer:
  « Met radio FIP en premier »). Spotify's player needs its CDN and `'unsafe-eval'` in that page's policy, which allows them there
  alone. Since ADR 246, where Akoste has an application at Spotify, the walk drives the walker's own Spotify app instead. Since ADR 247, the way to the next place is drawn in the walk.
- **Reserved first:** the walk is the first reserved feature (`walk-mode`, ADR 223). Trips asks Activations whether an account may
  use it through a port it owns, answered by an adapter over Activations' read model: a new relationship, Activations → Trips,
  declared in the context map. An account that may not is refused `WalkModeNotOpen` (403).

## Also decided

- **The voice of a place Akoste knows** is the device's, reading its summary: at once and in every town, nothing prepared. A visit
  with a guide keeps its guide's voice (Akoste's when it is voiced).
- **The fallback radio is FIP**, Radio France's music radio, its public stream played by the page.

## Consequences

- A new query and route in Trips, a new port of Trips answered by Activations, `walk-mode` in the reservable features.
- A new page, « Balade », reached from « Aujourd'hui »; Spotify's embed and the radio's host are allowed by the pages' policy.
