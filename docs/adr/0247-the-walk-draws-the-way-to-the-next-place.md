# 247. The walk draws the way to the next place

Date: 2027-01-02. **Accepted**, by the maintainer: « J'aime pas la vue itinéraire », « C'est peut-être à cause de la géolocalisation
qui doit continuer pendant le voyage ? », « Et avoir l'itinéraire in app »; then, asked: the map in OpenFreeMap's « Bright » style, the
turns on the screen only, and Google Maps kept as a fallback; then « Met un bouton pour avoir les consignes à voix haute ».

## Context

The walk (ADR 245) points to the next place with an arrow and its distance, and its « Y aller » opened OpenStreetMap's directions
page: a route drawn once, that does not follow the walker. Any page that opens another app or site also stops the walk itself: a
browser follows a position only while the page is shown, so the places passed by are no longer told.

OpenStreetMap's own directions ask a routing service on foot that the FOSSGIS association runs for the community
(routing.openstreetmap.de): free, no key, answered to a browser of another site, under a fair-use policy (no heavy use; it answers
429 to a client that asks too often). OpenFreeMap serves the OpenStreetMap map as vector tiles, in several styles, free, with no key,
commercial use allowed; MapLibre draws them in the browser.

## Decision

- **The way is drawn in the walk.** « Y aller » asks the routing service for the way on foot from where the walker is to the next
  place, and the page shows it under the next place: the next turn and how far it is (« Dans 40 m · Tournez à droite sur Rue des
  Arènes »), the length and the minutes on foot, and a map with the way, the place at its end and the walker, followed as they go
  unless they moved the map themselves. The walk goes on beneath: the places passed by are still told.
- **On the screen, and aloud on demand.** The turns are shown; a button under them has them said by the phone's voice (the owner, the
  same day: « Met un bouton pour avoir les consignes à voix haute »): each turn once when it becomes the next (« Dans 80 m, tournez à
  gauche sur… »), and again as the walker reaches it, never over a place being told. The radio is turned down while a turn is said;
  Spotify plays on. The choice is kept on the device.
- **Asked again only when the walker leaves the way.** More than 40 metres farther from it than they were when it was asked (the
  service starts a way on the nearest path, which may be across a square), and no sooner than 15 seconds after the last time: one
  walker asks seldom, as the service's policy wants. The way is put away when the next place is another (the walker arrived, or it
  was told), when the walk stops, or when the walker closes it.
- **The map** is OpenFreeMap's « Bright » style, drawn by MapLibre from cdnjs; its credits stay folded to their button, so as not to
  cover the way on a phone.
- **The walk is a player, in the guide's looks** (the owner, the same day: « Est-ce que l'on pourrait faire ressembler cette page
  plus à un lecteur à la Spotify ? Un peu comme la page guide »): the map, with the walker and the next place, is its artwork from
  the moment the walk has a position, and the way is drawn on it once asked; the place told or the next one is its track, with the
  arrow beside the distance; the distance walked towards the next place since it was pointed to is its progress; a round button
  starts and stops the walk, between skipping what is told and the pocket; « Y aller » and the voice of the turns are two pills
  under it, and the next turn a card below, as the guide's story is. Before the walk starts, a record spins in the map's place.
- **The walker may choose where to go** (the owner, the same day: « Fais 1 a 4 », of four proposals): « À suivre », a card as the
  guide's queue, lists up to four places ahead, the nearest first, the one pointed to marked; a tap points to another until it is
  heard, then the nearest again. The place told at the end of a telling is the one chosen. In the pocket, once a way is drawn, its
  next turn takes the arrow's place. The map can fill the whole screen, and Escape or its button brings it back. Over the walker's
  Spotify app, a turn is said with the app's volume turned down to 30 and put back after; a device that does not let its volume be
  set plays on.
- **The pocket is a mode, not a control** (the owner, the same day: « Le mode avec la lune est mal placé »): a pill named « Mode
  poche » beside « Y aller » and the voice of the turns; the play button keeps the middle, skipping what is told on its right, as
  the guide's next.
- **The next place is said to be where the walker goes** (the owner, the same day: « Le temple Diane en titre ici est trompeur »):
  « En route vers » above its name, « En ce moment » above a place being told, as the guide's stage names what it plays.
- **The walker's Spotify app shows as the guide's mini player** (the owner: « Peux tu améliorer cette vue »): a cover, the track and
  the device, a round button that pauses or plays the app; the long explanation is for before signing in, a line after.
- **The map only when needed** (the owner: « Mettre le mode carte seulement si besoin. Sinon garder le disque comme avant »): the
  record, spinning while the walk goes, is the artwork; the map takes its place once a way is drawn, and gives it back when the way
  is put away.
- **The radio shows as the Spotify app does** (the owner: « Peux tu faire de la même manière le lecteur de fip que pour Spotify ? »):
  a cover, FIP and Radio France, the same round play button; the stream plays unseen, without the browser's own controls.
- **No next place is pointed to; the map shows the places around** (the owner, 2 January 2027: « Le mode balade n'a pas besoin
  d'indiquer le prochain lieu. Si on clique sur la carte on voit les lieux autour »). This replaces, in the points above, the next
  place, its arrow and « À suivre »: the walk tells the places the walker passes and says nothing after. The record is the artwork;
  touched, or its corner button, it turns over to the map of the places around, each a button, the ones heard dim; a place touched
  draws the way to it, and only then does the player name it « En route vers », with its arrow, distance and progress, until it is
  told or the way is put away. The map goes back to the record by the same button.
- **The walk follows the walker even where nothing is around, and vibrates for a place come near** (the owner, the same day: « Si
  laisser le traçage même si il y a pas de lieu. Il doit détecter les lieux au alentour. Si il y a un proche, il peux faire une
  vibration »): the places around are asked again every 500 m walked, whether the last ask found any or failed; a place come within
  150 m, not heard yet, makes the phone vibrate once, before it is told at 25 m.
- **A place is told within 25 metres, no longer 50** (the owner, 2 January 2027: « Est ce que le lieu peut etre raconté à 10m au
  lieu de 50? », then, told that a place is one point at its middle and that a phone's position in a town is often 10 to 30 m out,
  « Va pour 25 m »). This changes the 50 metres of ADR 245.
- **Where the walk leads can be given up, its arrow on the right** (the owner, 2 January 2027: « Possibilité d'annuler les en route
  et met la flèche à droite », then « le annulé est mal placé » when it stood beside the distance): once a way is drawn, the « Y
  aller » pill becomes « Annuler », which puts the way away and the place with it; the arrow stands on the right of the place,
  larger; the distance is said once, under the progress (the owner: « La distance est là 2 fois »).
- **No head over the player** (the owner, the same day: « Je ne veux pas de scroll pour le bouton. Peux tu supprimer le balade en
  haut et mettre le nombre de lieux autre part ? »): the page's title is for screen readers only, the count of places and of places
  heard stands under « Balade en cours », and the walk's button is in sight without scrolling on a phone 750 px high; the record
  stands as far from the panel's top as from its sides (the owner: « La marge haute devrait être la même »).
- **Heading somewhere, its turns are said aloud** (the owner, the same day: « Quand on est en route vers quelque chose activer le son
  des directions »): touching a place turns the turns' voice on, as the speaker pill would; the pill still silences them.
- **Google Maps is the fallback**, under the way: on foot, in the phone's maps app, as Akoste's other directions. A way the service
  does not answer is said, with that link.
- **The walk page's policy** reaches OpenFreeMap and the routing service, loads MapLibre from cdnjs, and lets MapLibre draw in the
  workers it makes from blobs; that page alone.

## Consequences

- A walker follows the way without leaving the walk; the arrow stays for one who does not ask for it. 
- The way depends on a community service with no promise of availability: when it fails, the walk says so and Google Maps remains.
  A walk opened to many accounts would want a routing service of Akoste's own or a paid one, behind the same page.
- The site's other maps keep Leaflet and OpenStreetMap's tiles: moving them to OpenFreeMap is another decision.
- Nothing changes on the server, in the domain map or in the inventory.
