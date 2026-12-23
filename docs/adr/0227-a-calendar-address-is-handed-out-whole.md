# 227. A calendar's address is handed out whole

Date: 2026-12-23. **Accepted**, by the maintainer, after a trip planned from ChatGPT in which the assistant was given a trip's
calendar address it could not hand on: a path, `/v1/trip-calendars/….ics`, which no calendar application opens.

## Context

- A listing's calendar address (for other platforms), a member's trip calendar and an agenda's calendar (ADR 193) are each read
  by a calendar application, never by a page of Akoste: Google Calendar, Apple Calendar, Outlook or another platform is given the
  address and opens it as it is.
- The routes and the MCP tools answered a path from the server's root, with the prefix written as `v1` whatever `API_PREFIX` said.
  The site made it whole before showing it; an assistant, or a host copying it into another platform, could not.

## Decision

- **A calendar's address is answered whole**, by the routes and by the tools: the API's public address — its public URL
  (`PUBLIC_URL`) when one is named, the address the server listens at otherwise — then the prefix its routes are mounted at, then
  the calendar's path.
- The public address is the transport's to know: the wiring builds it once and passes it to the routes that answer an address and
  to the MCP server, which hands it to an operation as `served.api`. No handler and no domain object knows it; the handlers still
  answer the secret.
- The tools' descriptions say the address is whole and is given as it is.

## Consequences

- An assistant hands the address to the person, who adds it to their calendar application; a host pastes it into another platform.
- The site, which made a path whole, reads a whole address the same way.
- The tests: each address is whole, under the API's address, and opens as it is (a listing's, a trip's, an agenda's, over HTTP and
  over MCP); a renewed one reads, the old one reads nothing.
