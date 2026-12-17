# 157. Every address a person gives is fetched through one guarded fetch of the building blocks, and every listing photo is written again

Date: 2026-12-15. **Accepted**, as part of the fixes of the security audit of December 2026 (findings H1, M6, M7, M8). Amends
ADR 94 (outside calendars: https only, fetched through the guard, five at a time), ADR 108 (the guards of a photo's address), ADR 132
(the normaliser writes every photo again) and ADR 137 (the authorization server's fetches).

## Context

Akoste fetches addresses that people give it in four places: a listing photo's address (`AddListingPhotoFromUrl`, `ImportListingPhotos`),
a passport photo's (`SetPassportPhotoFromUrl`, through the same fetcher), the outside calendars a host links (feature 96), and, for the
authorization server (ADR 137), a client's metadata document and its `jwks_uri`, given by an anonymous caller. Only the photos' fetcher
was guarded (ADR 108), and that guard had gaps:

- it resolved the host name, checked the addresses, then let `fetch` resolve the name again: a name that answers a public address to
  the check and a private one to the connection (DNS rebinding) reached the private one;
- it did not refuse the IPv6 forms that carry or reach an IPv4 address (6to4 `2002::/16`, Teredo `2001::/32`, the IPv4-compatible
  `::a.b.c.d`), the local-use NAT64 `64:ff9b:1::/48`, nor the 6to4 relay `192.88.99.0/24`;
- its refusal said which private address a host resolved to (`x is not a public host (10.0.0.3)`): an oracle on the internal network.

The outside calendars were fetched with a plain `fetch`: `http` or `https`, any address, redirects followed, the body read whole, every
calendar at once. Any account could link ten internal addresses to a draft and read, in `GET /listings/{id}/imported-calendars`, which
answered (`unreachable` / `notACalendar`): a port scanner inside the cluster, and a way to exhaust memory. oidc-provider fetched with the
platform's `fetch` (behind its own check of the connected socket), with no limit on a `jwks_uri` body.

And only the import passed a listing photo through the normaliser: the site's bytes, the upload link and an address kept the bytes as
sent, with the phone's EXIF — its GPS position among them — published under a public address, while the map blurs the listing's place
by a hundred metres. The normaliser itself kept an image whose header showed no metadata byte for byte.

## Decision

- **One guarded fetch, in the building blocks** (`@Architecture/Infrastructure/Http/GuardedFetch`, with the address rule in
  `PublicAddresses`). It is mechanics, with no vocabulary, shared by Listings, Booking, Accounts (through Listings' fetcher, in the
  composition root) and the authorization server: a second copy in each context would drift. It answers a plain value — the body, or a
  refusal `notAllowed` / `unreachable` / `tooLarge` with a fixed sentence — and each context says it in its own words
  (`PhotoUrlNotAllowed`, `PhotoUnreachable`, `InvalidPhotoSize`; an outside calendar's `unreachable`).
- **What it fetches**: `https` only, no credentials in the address, never `localhost`; a host every address of which is public; each
  redirect followed by hand (`redirect: 'manual'`) and checked the same way, three at most; a deadline for the whole; a body read to a
  limit and stopped there, a declared length past it refused before reading.
- **It connects to the address it checked.** The network is undici's `fetch` through an `Agent` whose sockets connect with a pinned
  `lookup`: the name is resolved, every address it resolves to is held to the rule, and the socket is given only checked addresses; a
  name that resolves to a private address at the connection is refused there, before a byte is sent. An IP literal is checked as it
  is written (the socket does not resolve it). undici is a dependency of its own, at the major Node 24 ships (7.x), and its own `fetch`
  is used with its own `Agent`, so nothing depends on the version bundled with Node. `node:https` with the same `lookup` was the other
  way; undici keeps the `fetch` shape every adapter and test already speaks.
- **The rule** refuses, in IPv4: 0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.0/16, 192.88.99/24, 192.168/16, 198.18/15,
  198.51.100/24, 203.0.113/24, 224/3; in IPv6: `::/96` (unspecified, loopback, IPv4-compatible), `64:ff9b::/96`, `64:ff9b:1::/48`,
  `100::/64`, `2001::/32`, `2001:db8::/32`, `2002::/16`, `fc00::/7`, `fe80::/10`, `fec0::/10`, `ff00::/8`; an IPv4-mapped address is
  judged as the IPv4 it maps, in any spelling.
- **A refusal names nothing behind the address**: not the host a redirect pointed to, not what a name resolved to, not the network's
  error (`ECONNREFUSED 10.…`). Whether a name resolves at all stays visible (`unreachable` against `notAllowed`), as it is to anyone
  with a resolver.
- **Outside calendars** (amends ADR 94): a new link is `https://` only (`InvalidOutsideCalendarUrl`); a link kept from before as
  `http://` is never fetched, and read as `unreachable` — its host is told it stopped answering after six hours, as for any link that
  does not answer, and replaces it with its `https` address (every calendar the hosts use serves one). ADR 160 then rewrote the links
  kept as `http://` to their `https://` address. A calendar is read to
  2 MB in 10 seconds, and the sweep fetches five at a time.
- **The authorization server** (amends ADR 137) gives oidc-provider the guarded fetch as its `fetch`, so a client's metadata document,
  its `jwks_uri` and its `sector_identifier_uri` are fetched only from public https addresses, whoever asks; the library's own
  `dispatcher` is not used. Their bodies are bounded (`fetchResponseBodyLimits`: 5 KB, 64 KB, 64 KB).
- **Who may add a photo is decided before an address is fetched** (amends ADR 108): `AddListingPhotoFromUrl` loads the listing and asks
  it whether the caller may add a photo (`photoRoomFor`: the host or a manager, a listing not archived, room left) before fetching, as
  the import already did; a passport photo is the caller's own, and needs only a signed-in caller.
- **Every listing photo is written again** (amends ADR 132): the site's bytes, the upload link, an address and an import all go through
  `SharpPhotoNormaliser`, and the normaliser always decodes, turns upright and writes the image again in its own type with no metadata,
  whatever its header said; the size kept and answered is the bytes written. A passport photo was written again already (ADR 145).

## Consequences

- No outbound fetch of a person's address reaches a private address, by name, by literal, by redirect or by rebinding, and no answer
  says what is behind one.
- A JPEG is compressed again at quality 90 and a PNG written again: a photo's bytes differ from the file sent, and a file at the limit
  may come out a little larger and be refused by the size rule.
- A host whose outside calendar is still `http://` sees it `unreachable` until they give its `https` address; ADR 160 rewrites the links
  kept as `http://` to `https://` on the next start, so only one whose https twin the listing already follows stays so.
- The listing photos kept before this decision are not written again by it: ADR 160's backfill writes them again, a few at a time,
  through the same normaliser.
- The suites give the guarded fetch a fake network (`photoNetwork`, `calendarNetwork`, `oauthFetch`) and the real guard runs over it;
  only the pinned connection is tested against the machine's sockets.
- Attachments of a conversation and a transfer proof are still kept as sent: they are private to their parties, not published; ADR 160 keeps
  that decision.
