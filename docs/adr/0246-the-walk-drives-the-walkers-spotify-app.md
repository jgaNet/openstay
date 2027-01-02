# 246. The walk drives the walker's own Spotify app

Date: 2027-01-02. **Accepted**, by the maintainer: « Je suis connecté mais je vois preview », then « Oui prépare la version qui pilote
l'app Spotify ».

## Context

The walk (ADR 245) embedded Spotify's player in its page. A browser tells that player who is signed in to Spotify only through
Spotify's own cookies, which a phone's browser mostly refuses to a page of another site: Safari does, an iPhone's installed web app
keeps a storage of its own, and a private window does. The maintainer, signed in, heard 30-second previews. A walk also wants the music
to go on with the screen off, which a player inside a page cannot do.

Spotify lets an application pause and play again what a person's Spotify app plays, through its Web API, once the person has let it,
and only for a Premium account. An application in Spotify's development mode is used by a few accounts its owner names in Spotify's
dashboard; more takes Spotify's review, which it keeps to established organisations (Spotify's developer blog, February and July
2026).

## Decision

- **The walk drives the walker's own Spotify app.** The walker signs in to Spotify once, from the walk's page, with Spotify's
  authorization code flow and PKCE, which needs no secret; the page asks to read and to control playback, and nothing else. The
  music plays in their Spotify app, on their phone, as they chose it there; the page pauses it while a place or a guide is told and
  plays it again after, as it did the embedded player.
- **In the browser alone.** The tokens are kept on the walker's device, in the page's own storage, and never reach Akoste's servers:
  no context, port or table of Akoste knows a Spotify account (ADR 245 said Akoste never holds one; it still does not). Signing out
  removes them.
- **Akoste's application at Spotify is named by the page.** Its client id is public and stands in a `meta` of the walk's pages; empty,
  the walk embeds Spotify's player as before. The maintainer registers the application at Spotify, with `/spotify/callback` as where Spotify sends the walker back — one address for both languages, a page that sends them on to the walk they left, in its language, where signing in ends — and names in Spotify's dashboard the accounts that may use it while it stays in development
  mode.
- **What Spotify refuses is said, never hidden.** No Premium: the page says so and points to the radio. Nothing open in the Spotify
  app: the page asks the walker to start their music there. A pause of what was already paused is no refusal to tell.
- **The walk page's policy** lets it reach Spotify's sign-in and Spotify's API, and nothing more.

## Consequences

- A walker with Premium hears whole tracks, screen off, on an iPhone as on Android; a walker without it keeps the radio, first in the
  switch.
- Only the accounts the maintainer names at Spotify can sign in while the application stays in development mode: the walk is reserved
  to chosen accounts anyway (ADR 223, ADR 245).
- Nothing changes on the server, in the domain map or in the inventory: Spotify is an outside system of the browser only.
