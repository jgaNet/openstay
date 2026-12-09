# 136. The site has a page for every listing the search shows, written from the API every hour

## Context

On 9 December 2026 the owner asked how OpenStay is found by assistants that search the web (ChatGPT, Claude, Perplexity): an
assistant reads a few pages and cites the ones that state plain facts. The site had `robots.txt` open to their crawlers, a
`llms.txt` and structured data on its home page, and no page for any listing: a listing was read only by `site/listing/#<id>`,
a page that fetches the listing in the browser and says `noindex`, and the sitemap named fourteen pages, none of them a home.
`llms.txt` still said the MCP server was served locally only, when it had been live for weeks.

The site is static files published by GitHub Pages; the listings live in the API. The storm `indexable-pages` decided what a
page shows and which listings have one.

## Decision

- **Which listings.** Exactly the ones the search shows: published, listed by their host, not a unit of a room type, not of a
  suspended host, not an example. Booking answers them as one index, `GET /listing-index` (`GetListingIndex`), with the search's
  own exclusions, so that the two never differ; Hotels answers `GET /establishment-index` (`GetEstablishmentIndex`), every
  published establishment with a room type that has a published unit whose host is not an example; Hotels asks Accounts which
  hosts are examples through a port it owns (`ExampleHosts`). Anyone reads both; neither refuses.
- **Where the pages are made.** By the publication of the site itself: the pages workflow runs `yarn site:pages` before it
  uploads the site, at every change of the site, once the API is deployed, and every hour. It reads the two indexes, then each
  listing and establishment through its public read (`GET /listings/{id}`, `GET /establishments/{id}`) in French and in English,
  and writes a page per listing (`/logements/<id>/`, `/en/homes/<id>/`), per establishment (`/etablissements/<id>/`,
  `/en/establishments/<id>/`), per city (`/villes/<city>/`, `/en/cities/<city>/`), the index of the cities, and
  `sitemap-pages.xml`, which `robots.txt` names beside `sitemap.xml`. The generated directories are never committed. Nothing new is
  served: the API answers reads, the site stays files. A listing that enters or leaves the search enters or leaves the pages
  within the hour.
- **A read that fails fails the build.** Pages keeps the site published before, rather than one with its pages missing; the
  next run tries again.
- **What a page shows.** What the public read shows, nothing more: title, description, city, capacity, rooms, amenities,
  settings, photos, the nightly price it starts from and the cleaning fee, the cancellation policy, the rating and the number of
  reviews, whether OpenStay verified it; never an address nor arrival instructions; a home's point is the one anyone reads (to
  within 100 metres, ADR 115). A price is said as a starting price: a stay is priced by a quote. Each page carries its facts as
  schema.org data (`VacationRental`, `Hotel`, `ItemList`), its two languages as alternates of each other, the site's manifest,
  and a link that books it on the site's interactive page. A listing's text is its translation into the page's language when its
  host gave one, its own otherwise (ADR 85); the labels beside it are the site's own, read from its listing page.
- **The files for assistants.** `llms.txt` and `llms-fr.txt` say the MCP server is live at `https://api.openstay.exostic.com/mcp`
  and that reading needs no account, and point at the cities' pages; `/.well-known/mcp.json` is a server card naming the endpoint,
  its transport and its authorization metadata.

## Consequences

- An assistant that searches the web finds a page per home with its facts, and a page per city that lists them; the pages are
  plain HTML, read without running a script.
- The pages are at most an hour old. A change a host makes shows on the interactive page at once and on its indexable page at the
  next run; a quote always reads the API.
- The publication of the site now depends on the API answering: while it does not, the site published before stays.
- Rendering lives in `src/Bootstrap/Site/indexablePages.ts`, pure and tested; reading and writing in `writeIndexablePages.ts`, held
  by a suite that runs it against an application.
