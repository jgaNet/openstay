# The brand

The product's name, the signature under its logo, the site's and the API's domains, and the taglines of the pictures
shared with a link live in one file, [`brand.json`](brand.json). Nothing else is edited by hand to change them.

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
   - the pictures shared with a link (`site/og.png`, `site/en/og.png`), redrawn; this step loads Fraunces and Inter
     from Google Fonts;
   - the changed files, formatted.
3. Read the diff, run the checks, commit.

`yarn brand:check` (run by CI) refuses a `brand.json` not yet applied, a lockup that is not the one `brand.json` draws,
and a former name (`applied.json` keeps the list) still written as a word.

## What it does not touch

- Identifiers: `window.OpenStay`, `OpenStayMcpServer`, `OPENSTAY_*`, the `openstay-icon-*.png` files, the
  `openstay-site-v1` cache. The name is replaced only where it stands as a word, never inside an identifier or after a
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
