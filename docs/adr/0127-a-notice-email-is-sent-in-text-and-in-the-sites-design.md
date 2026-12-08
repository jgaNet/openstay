# 127. A notice's email is sent in plain text and in the site's design, both from one content

## Context

The notices sent by email (ADR 12 and the notices after it) were plain text: a greeting, paragraphs, a page's address written
out, a signature. On 8 December 2026 the owner asked for emails that look like the site.

## Decision

- **One content, two forms.** Each notice is worded once, as blocks: a paragraph, a code to type, a quote of what someone wrote
  (a host's arrival instructions, an administrator's reason), and the page where the person acts, with its label, the sentence
  that leads to it and a reference line beside it when there is one (a conflicting calendar's address). The plain text and the
  HTML are both rendered from those blocks, so that they never say two things; the plain text is what it was, word for word.
- **Both parts in one email.** The SMTP service sends the text and the HTML as one email (`multipart/alternative`): a client
  that reads no HTML shows the text.
- **The site's design, as an email client reads it.** One white card on the site's background, the logo and the name above it,
  the subject as its title, the action as the site's teal pill button, a code set apart in the site's soft teal, a quote with the
  site's teal rule, the signature below the card: the colours and type of `site/home.css`, written in inline styles and tables,
  which every client reads. The logo is the PNG the site serves (`/brand/openstay-icon-150.png`): clients do not all show SVG.
  The first paragraph is the preview a mailbox shows.
- **What a person wrote is never markup.** Every value placed in the HTML is escaped: a host's instructions or an
  administrator's reason are shown as they were written, line breaks kept, and nothing in them is read as HTML.

## Consequences

- A new notice is written as blocks, and gets both forms; a sentence changed in one is changed in the other.
- The email is light whatever the reader's theme (`color-scheme: light`): a client's own dark mode may still invert it.
