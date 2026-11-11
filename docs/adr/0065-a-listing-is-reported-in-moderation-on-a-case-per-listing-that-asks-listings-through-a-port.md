# 65. A listing is reported in Moderation, on a case per listing that asks Listings and Accounts through a port Moderation owns

## Context

Request 63 (`conventions/storms/reporting-a-listing.yaml`): a signed-in account that can see a listing reports it, with a reason from
`inaccurate`, `scam`, `offensive`, `unsafe` or `other`, and, if it wishes, details of at most 1,000 characters. The listing's host and the
members of its organisation cannot report it. An account has one open report per listing: a second one is refused while the first waits
for the administrators, and once they close it (request 64) the account may report again. Several accounts may each hold an open report
of the same listing. Two reports sent at the same moment by one account make one open report. The report changes nothing by itself: the
listing stays found, quoted and booked as before. It waits for the administrators, as a report of kind `listing`.

The storm decided two hot spots before the code: the one-open rule is Moderation's, keyed on (reporter, subject) in the case of the
listing; and whether the listing can be seen and who hosts and manages it is asked of Listings through a port Moderation owns.

## Decision

- **The case of a listing is the aggregate.** `ModerationCase` (`src/Contexts/Moderation/Domain/ModerationCase/`) is the case of one
  listing and holds its open reports, one per account. Its id is generated when the case is opened. Each report is an entry of the case
  with its own id, born in `reportListing`, which the command's result carries (`{ id }`).
- **The rules are the case's.** `reportListing` refuses, in this order: a listing the caller cannot see is `NotFound` (a draft is seen by
  its host and its organisation's members, a published one by anyone, as Listings says); the host and the members of its organisation are
  refused with `CannotReportThisListing`; a reason outside the list is `InvalidListingReportReason`; details over 1,000 characters are
  `InvalidListingReportDetails`; and a second open report by the same account is `ListingAlreadyReported`. The reason list and the length
  live once, in `ListingReportRules.ts`. A success records `ReportMade` (`ReportMadeEvent`, kind `listing`).
- **The port is Moderation's, answered from two read models.** `IListingHosts` (contract `ListingHosts`) says, for the caller, whose
  listing it is, whether the caller can see it, and whether the caller is a member of the organisation it is in. Its adapter in
  Moderation's Infrastructure reads Listings' read model (`IListingQueries`, `canBeSeenBy`) and Accounts' organisation read model
  (`IOrganisationQueries`). The composition root gives it both, as it does for Messaging and Reviews.
- **Two at once is one open report, by the version and a unique index.** The case is saved with the version it was read at (an
  `UPDATE ... WHERE version = ?`, or an `INSERT ... ON CONFLICT (listing_id) DO NOTHING` for a case not yet kept). The reports are kept in
  `moderation_listing_reports`, with a partial unique index on (listing, reporter) while a report is open. A concurrent writer's conflict
  is retried by the command handler from a fresh read, and the second report is then refused as `ListingAlreadyReported` (ADR 53, CONC-OPTIMISTIC).
- **The route answers at once.** `POST /listings/{id}/report` is `awaitCommand` with status `201` and `{ id }` (request 1; the same shape
  as the attachment upload). The body is checked for its shape only: `reason` is a string, `details` optional (API-BODY-SHAPE); the values
  are refused by the case. A missing caller is `401`, a refusal is a `4xx` named by its rule.
- **The relationships are declared in the domain map.** Listings → Moderation is `owned-port`, customer-supplier and anti-corruption layer,
  carrying `ListingHosts`. Accounts → Moderation already exists for the administrators; its why now also says that membership is Accounts'
  fact, read by the same adapter.

## Consequences

- An open report is not an administrator's yet: reading and closing listing reports is request 64, which closes the entries of the case,
  and then a closed account may report the listing again through the partial index.
- A listing report changes nothing a reader sees. Listings and Booking are unchanged.
- Two adapters over the same two read models now exist for different questions (Messaging's `IListingHosts`, Moderation's `IListingHosts`):
  each context keeps its own port and its own words, as ADR 58 and 60 decided.
