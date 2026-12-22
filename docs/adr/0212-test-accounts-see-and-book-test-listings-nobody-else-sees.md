# 212. Test accounts see and book test listings nobody else sees

Date: 2026-12-22. **Accepted**, by the maintainer, who could not test the search and the traveller's side without listings across
France, and asked for a test traveller who sees every test listing and a test host who creates many of them. Asked where, they
chose production, visible to testers (« Prod, visibles des testeurs »); no payment (« Sans paiement »); about a thousand listings
(« 1000 environ »); test only, both ways (« Non, test seulement »); prices shown and card payment refused (« Prix affichés,
paiement refusé »); and a script over the public API (« Script par l'API publique »). The storm is
[`conventions/storms/test-accounts.yaml`](../../conventions/storms/test-accounts.yaml).

## Context

A search is worth testing on many listings in many places, and a booking on a real calendar, a real search index and the real
assistant: in production. The demo mark (`DEMO_EMAILS`, `mark-as-demo`) shows a host's listings to everyone as examples, and
refuses them all to everyone: it is a showcase, not a test bed. A thousand fake listings shown to real travellers would be a lie,
and a real host booked by a tester would be a stay that never happens.

## Decision

- **Accounts keeps the mark.** An administrator marks an account as a test account and removes the mark
  (`POST /admin/accounts/{id}/mark-as-tester`, `/unmark-as-tester`); the accounts `TESTER_EMAILS` lists are marked at each start.
  Any open account may be marked, a traveller's as well as a host's: a closed one is refused (`AccountIsClosed`), a repeat by
  `AccountIsTester`, an unmark of none by `AccountNotTester`. The account's snapshot carries `tester`.
- **Booking hears it.** `AccountMarkedAsTester` and `AccountUnmarkedAsTester`, published in the shared kernel, keep Booking's set
  of test accounts (`testers`), as the demo mark keeps its demo hosts: the relationship Accounts → Booking exists, and gains two
  contracts.
- **A test host's listing exists for test accounts only.** A search leaves it out unless the caller is a test account; the index
  of listings (the sitemap) always leaves it out. Listings answers its page with 404 to anyone else, the host and the members of
  its organisation aside, asking Accounts through its `IHosts` port. A quote, a hold, a group hold and a booking of it are refused
  as `NotFound`, the answer an unknown listing has: a real traveller cannot tell a test listing from none.
- **A test account books test listings only.** It finds every listing, so the search is tested on the real catalogue too, and is
  refused a real one by its own name, `NotATestListing`.
- **No card pays a test listing.** `PayBooking` refuses `PaymentOfATestListing` before the provider is asked, asking Accounts
  through a port Payments owns (`ITestHosts`); the test host declares the booking paid directly (ADR 40), and the stay goes on.
- **The listings are made by a script over the public API** (`deployments/test/seed.mjs`), like the demo accounts': signed in as
  the test host, about a thousand listings around the chef-lieu of each département, overseas included, varied in kind, price,
  policy, mode and amenities, one in twelve hosted for free, twenty photos under the Unsplash licence reused. It stays under the
  rate limits (ADR 158), and is re-runnable: a listing it already published is kept. No seed reaches the database.
- **The site's search sends the person's token**, so that a signed-in test account finds the test listings there too.

## Consequences

- A test account changes what one person sees, never what anyone else sees; removing the mark makes a host's listings everyone's
  again, at once.
- The host page of a test host (`/hosts/{name}`) and a hotel it would open are not filtered: the test host opens neither. A test
  host's listing answered by id on a route that reads no caller (its reviews, its price) still answers; the id is known to test
  accounts only.
- The passwords of the two accounts are kept in a password manager, never in the repository.
