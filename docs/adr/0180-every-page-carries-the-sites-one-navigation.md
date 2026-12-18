# 180. Every page carries the site's one navigation, its header and its footer

Date: 2026-12-18. **Accepted**, by the maintainer, who asked for the navigation and the menus of the whole application to be
reviewed, in three steps: the header, then a common footer, then the pages that still had their own.

## Context

nav/nav.mjs already wrote the header of the application's pages and of the home page: the bar, the account menu, the mobile menu
behind the menu button and the bar of shortcuts at the bottom of a phone's screen once signed in. Thirty-three of the forty-one
French pages had no footer, and the eight that had one carried six different versions, written by hand. The legal pages, the
developers' page, the connect page and the two assistant pages had their own header and their own stylesheet, and the pages the
publication of the site writes from the API (ADR 136) had a bar of their own with the logo and the other language alone.

## Decision

- **One footer, written by nav/nav.mjs** between `<!-- footer:start -->` and `<!-- footer:end -->`, on every page that carries
  the header: a line on what Akoste is; three columns of links (Akoste, the AI assistants, help and legal); the licences (texts under
  CC BY-SA 4.0, code under AGPL-3.0), the code, `llms.txt`, installing the app on the home page, and the other language. The link
  to the page shown says so (`aria-current`). `yarn nav:check` refuses a page whose footer is not the one it writes.
- **The navigation's styles live in `nav.css`**, which every page links after its own stylesheet; the colours, the typefaces and
  the radii it uses are set on the bar, the footer and the bar of shortcuts themselves, so that a page's own stylesheet changes
  neither.
- **The pages that had their own header take the common one**: their header goes, the links to their own sections stay as a row
  under the bar (`page-toc`), and the rules of their stylesheets that styled the old header and footer go with them. The chat
  window drawn on the assistant pages is a `chat-bar`, no longer a `bar`.
- **The pages written from the API carry it too**: the publication reads the header and the footer from the site's listing page
  in each language, writes every address again from where the generated page sits, and sends the other language to the page's own.
  Their policy runs the site's own script (`script-src 'self'`), the navigation's, and still nothing inline and nothing reached.
- **The offline page keeps its own**: it is shown when nothing can be reached, and links to nothing.

## Consequences

- A link added to the navigation is added once, in nav/nav.mjs, and reaches every page with `yarn nav:apply`, the generated ones
  at the next publication.
- A page added under the site's root carries the header and the footer from its first `yarn nav:apply`; `yarn nav:check` refuses
  it otherwise.
- A generated page now loads `nav.js`: a person signed in sees their account menu there as on the rest of the site, from what the
  last visit kept; it still reaches no API.
