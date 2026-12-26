# The brand

The product's name, the signature under its logo, the site's and the API's domains, where the name stands beside the
logo, the app icon's colours and the taglines of the pictures shared with a link live in one file,
[`brand.json`](brand.json); the logo itself is drawn in [`mark.svg`](mark.svg), and its bolder cut for small sizes in
[`mark-small.svg`](mark-small.svg). Nothing else is edited by hand to change them.

## Changing the name

1. Edit `brand.json`: `name` (and `site`, `api` or `signature` if they change too).
2. Run `yarn brand:apply`. It carries the change into every file and records it in `applied.json`:
   - the name wherever it stands as a word, in its own case and in capitals (the passport's stamps); in a link's query
     it is percent-encoded;
   - the French elision and the English article follow the new name's first letter: « d’Akoste » becomes « de Port
     Ouvert », “an Akoste page” becomes “a Port Ouvert page”, and back;
   - the domains, as written;
   - the lockup drawn in every header (the arch, the name outlined, the quay, the signature), regenerated from the fonts
     in [`fonts/`](fonts);
   - the pictures shared with a link (`web/static/og.png`, `web/static/en/og.png`), redrawn; this step loads Fraunces and Inter
     from Google Fonts;
   - the changed files, formatted.
3. Read the diff, run the checks, commit.

`yarn brand:check` (run by CI) refuses a brand not yet applied (`brand.json`, or a mark whose fingerprint `applied.json`
does not carry), a lockup, an icon or a stamp that is not the one the brand draws, and a former name (`applied.json`
keeps the list) still written as a word.

## Changing the logo

1. Draw the logo in `mark.svg`, and its cut for icons and stamps in `mark-small.svg` (the same drawing, with strokes
   thick enough for 32 px; the same file twice is fine). A mark is flat shapes only (`path`, `circle`, `ellipse`, `rect`,
   `line`, `polyline`, `polygon`; no group, no text) in a `viewBox` that starts at `0 0`:
   - `currentColor` is the ink: the text's colour in a header, `icon.ink` on the app icon, the stamp's ink;
   - any other colour is an accent, kept as it is (the lantern's `#f5b800` today); a stamp inks it too.
2. Say in `brand.json` where the name stands beside it, in the mark's units (`lockup`):
   - `nameAt`: where the name's ink starts; `baseline`: the name's baseline; `signatureAt`: the signature's baseline;
   - `quay`: the line the name stands on, from `from` to the name's end, at `y`, `width` thick; `null` for none.
3. Run `yarn brand:apply`. It redraws the lockup in every header, the icons (`web/static/favicon.svg`,
   `web/static/brand/akoste-icon.svg` and its PNG in 150, 256 and 512, the plugin's `icon.svg` and `logo.svg`), the logo in
   the passport's stamps (the code between the `brand:mark` comments of `web/static/ink-stamp.js`) and `og.png`.

Still by hand after a new logo: the illustrations drawn around it (the right half of `og.png`, the home page), the `∩`
that stands for it in the plain-text emails, and the charter in the design canvas. The command says so.

## What it does not touch

- Identifiers: `window.Akoste`, `AkosteMcpServer`, `AKOSTE_*`, the `akoste-icon-*.png` files, the
  `akoste-site-v1` cache. The name is replaced only where it stands as a word, never inside an identifier or after a
  `.`.
- The records: `docs/` (the decisions, the legal texts already accepted), `conventions/`, the `CLAUDE.md` guides. They
  say what was true when they were written.
- What lives outside the repository: the DNS and the certificate of a new domain, the charter in the design canvas, the
  connector's name in an assistant where it was already added.

## The lockup

Barlow Condensed (SIL Open Font License, [`fonts/OFL.txt`](fonts/OFL.txt)): the name in 700, capitals 15 units high
beside the arch (34 × 38), tracking 0.10 em with the font's own spacing, 5.5 units of air after the arch, 1.6 between
the baseline and the quay; the signature in 600, capitals 4.4 units high, tracking 0.22 em, right-aligned under the
quay's end. `node brand/brand.mjs lockup` prints it.
