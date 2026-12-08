# 131. The installed site shows my bookings offline, and an offline page for the rest

## Context

The site is an installable app (ADR 129), and its service worker cached nothing: without a network, the app showed the browser's
error page. A traveller arriving at a stay is the person most likely to be without a network, and the one who most needs what the
site holds: the address, the dates and the host's arrival instructions. On 8 December 2026 the owner asked for an offline mode,
and chose all three of what was proposed: an offline page, the site's files kept, and my bookings readable offline.

## Decision

- **The network first, then the copy.** The service worker reads each of the site's own pages and files from the network, as
  before, and keeps the last copy of each, under its path (a page reads its query and its fragment itself). When the network
  fails, or takes more than three seconds, the copy is shown, and the network still renews it. The offline page and my bookings,
  in French and in English, with what they need, are kept as soon as the worker is installed. An older cache is dropped when a
  new worker takes over.
- **An offline page for the rest.** A page never opened on the device, without a network, is answered with the offline page, in
  the page's language, at the page's own address: reloading tries the page again, and the page reloads itself when the browser
  says the network is back. It says what happened and leads to my bookings. Nothing is redirected: the address stays the one
  asked for.
- **The API is not the worker's business.** The API is another origin, read with the account's token: the worker never answers
  it, and never keeps what it answers. A page that must show something offline keeps it itself, in the browser's storage, and
  says so. My bookings keep the list, each booking read, the listing it is for and the arrival instructions of a paid stay; offline,
  they are shown with the time they were read, and a sentence that they may have changed since.
- **What acts waits for the network.** Offline, a copy shows no button that acts (paying, confirming the arrival, writing to the
  host, sending a proof, opening a claim): each is decided by the API when it arrives, and a copy cannot decide it.
- **The copy is the account's, and goes with it.** It lives on the device only. Signing out, a refusal of the token, another
  account signing in, or an administrator starting or stopping acting as an account (ADR 125) clears it; nothing is kept while an
  administrator acts as an account. A booking the API says is gone (404) or no longer the caller's (403) is forgotten.

## Consequences

- The site's files are those of the last visit when the network is slow: a page and its script may then come from two versions
  of the site, until the next visit renews them. The worker's cache name changes when what it keeps changes.
- The fonts come from another origin and are not kept: offline, the site shows the device's fonts.
- A page other than my bookings that wants to be read offline keeps its reads the same way (`callKept` in `site/api.js`), and
  hides what acts while it shows a copy.
- The arrival instructions, private to the traveller, stay on their device after the stay until they sign out or the booking is
  read again; the copy is in the browser's storage for the site, which no other site reads.
