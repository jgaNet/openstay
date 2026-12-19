# 190. A proposal without a picture takes one from Wikipedia, credited

Date: 2026-12-19. **Accepted**, by the maintainer, on a screenshot of the stage's cards in ChatGPT: « Peux-tu rendre le design un peu
plus sympa ? Peux-tu trouver des images sur le net si tu n'en as pas ? », then « C'est mieux !! » on the new cards.

## Context

The outings and places a stage proposes (ADR 189) carry the picture their source gives. DATAtourisme's API gives one for some, its
daily files for none: most cards were a coloured square with an icon, and their titles came as the tourist office typed them, often
in capitals (« COL DE PEYRESOURDE »). A card that shows the place is what makes a traveller want to keep it.

## Decision

- **A proposal with no picture takes one found on Wikipedia**, behind a port Trips owns, `ITripPictures`, answered by
  `WikipediaTripPictures`: the articles within 1.5 km of the proposal's point, in the page's language (`fr`, `en`), whose title names
  the proposal (every word of the article's title in the proposal's, accents and small words set aside, and enough of them), and that
  have a picture. The picture is the article's own, as the encyclopedia's API answers it (a thumbnail of 800 pixels), served from
  Wikimedia's media servers (`upload.wikimedia.org`, `thumb.wikimedia.org`) and no other address.
- **The picture is credited**: each proposal answers `imageCredit` beside `imageUrl` — the author, the licence and the file's page on
  Commons, read from the file's metadata (as plain text) — and every card shows « Photo : author, licence » linked to that page. A
  picture from the source has no credit of its own (`imageCredit: null`): the source is credited as before.
- **Finding a picture never refuses**: a Wikipedia that does not answer in four seconds, or answers nothing that names the place,
  leaves the proposal as it was. With `WIKIPEDIA_API_URL` unset (`https://{lang}.wikipedia.org/w/api.php` in production), no picture
  is looked for. Pictures found are remembered by the server (5,000 at most), so a deck opened again asks nothing.
- **A title in capitals is written as a name** (« Col de Peyresourde », « Lac d'Oô »), with the small words of French and English in
  lower case; a title written otherwise is kept as it is.
- **The cards show the place**: the picture (or the kind's colours and icon) with the title on it, the kind and the distance on it,
  the days to choose as chips, the reason, the hours when they are unknown, the publisher and the photo's credit, and two round
  buttons, on the trip's page and in the view `show_stage_outings` / `show_stage_sights`, whose frame may load Wikimedia's media
  servers.

## Consequences

- Wikipedia's rules ask a client to name itself and to ask little: the server says who it is (« Akoste/1.0 »), asks one search and one
  credits question per deck, and remembers what it found. Its rate limits can leave a deck without pictures for a while, which is
  only a plainer card.
- A place with no article, or an article whose title does not name it, keeps its plain card: no picture is better than another
  place's.
- The match is by name and distance only; a picture of the right place's article that shows something else (a map, a coat of arms)
  is possible, and is the article's choice.
