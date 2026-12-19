# 185. French writes a day in figures day, month, year, whatever the browser's language

Date: 2026-12-19. **Accepted**, by the maintainer, who asked that a date in French read DD/MM/YYYY.

## Context

The French pages wrote their days in three ways: in words in a sentence (« jeudi 18 décembre 2026 »), in short words in lists
and summaries (« 18 déc. 2026 », « 10–17 juil. »), and once raw (« 2026-12-18 », the stays taken elsewhere on the host's page).
The fields where a day is chosen were the browser's own date fields, which write the day in the browser's language, not the
page's: 12/18/2026 on a French page read in a browser set to English.

## Decision

- **A day written in figures, on a French page or in a French email, is written JJ/MM/AAAA**: « 18/12/2026 », a range
  « 14/01/2027 – 15/01/2027 ». That covers the lists, the summaries and the chips (the bookings received, the search's windows and
  cards, the search the home page understood, the agents of an account, the stays taken elsewhere), the welcome stamp of the
  passport and of its email, and the subject that names a stay's email thread. `Akoste.figures(day, locale)` writes it on the site.
- **A day in a sentence keeps its words** (« du 18 au 21 décembre 2026 », « jeudi 18 décembre »), in the emails, the notices and
  the pages, and so does a month (« avril 2026 »).
- **A date field on a French page is a field in figures.** `api.js` makes each of them, there when the page opens or added later,
  a text field that shows and takes JJ/MM/AAAA (also « 1/2/2027 », « 18-12-2026 », « 18122026 », or a day pasted as 2026-12-18),
  whatever the browser's language; its `value`, and the form's data, stay the calendar day (YYYY-MM-DD) every page reads and
  writes, so no page changes. A typed day is held to the field's `min` and `max`, with the reason in French, and a button beside
  it opens the browser's own calendar where the browser offers one (`showPicker`).
- English keeps its own words: the English pages and emails are unchanged, and their date fields stay the browser's.

## Consequences

- A French reader sees one way of writing a day in figures, the one they write themselves, on every page and in every email.
- The calendar a French field opens is still the browser's, in the browser's language; the day it gives is written in figures.
- The listing widget embedded on other sites (`embed/listing.html`) does not load `api.js`: its fields stay the browser's.
