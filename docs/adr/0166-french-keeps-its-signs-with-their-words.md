# 166. French keeps its signs with their words

Date: 2026-12-17. **Accepted**, by the maintainer, after a notice read « Votre séjour est payé. Bon voyage » with its « ! » alone
on the next line.

## Context

French puts a space before « ! ? ; : » and inside « guillemets ». Written as an ordinary space, it lets a line break there, and a
narrow screen shows the sign alone at the start of the next line. The notices the server words, the site's French pages and the
French strings of the site's scripts all wrote it as an ordinary space.

## Decision

- **The space before a sign holds.** In French, the space before « ! ? ; » is a narrow no-break space (U+202F), the one before
  « : » and inside « » a no-break space (U+00A0). Only a space already written is made to hold: none is added, so a time (10:00),
  an address or a query string stay as they are.
- **The notices.** Notifications sets its own words so in every French notice, in the inbox, the push and the email
  (`FrenchTypography`); what a person wrote (a host's instructions, a message, an administrator's reason), a code and a link are
  left as written.
- **The site.** `yarn typo:apply` sets the French pages of the site (their text, the attributes a reader sees or hears, the strings
  of their inline scripts) and the French strings of the site's scripts; `<pre>`, `<code>`, `<style>`, a script's code, comments
  and regular expressions are left alone (the scripts are read with acorn), and a script's string is set only when it reads as
  French prose. The indexable pages written when the site is published set their own French words so in their generator.
  `yarn typo:check` refuses a page or a script that is not set so, in CI, as `nav`, `brand` and `csp` do for theirs.

## Consequences

A French sentence written with an ordinary space before its sign is refused by the check until `yarn typo:apply` is run; a test
that reads French text from a page or a notice reads it with these spaces. The pages `yarn site:pages` writes when the site is published (listings, cities, hotels) carry their
French words set so in their generator, and a test renders them to hold it; what a host wrote is shown as written.
