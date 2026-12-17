# 167. A listing has a history, each reads it as its host, a traveller or an administrator

Date: 2026-12-17. **Accepted**, by the maintainer, on the request for a history of the events of each listing, as a host, a
traveller and an administrator see them. Builds on the booking history (feature 9) and the audit log.

## Context

What happens at a listing is kept in many places, each by the context whose fact it is: a booking's every change of state in
Booking's history (feature 9), the reviews of its stays in Reviews, the claims in Support, the reports and their decisions in
Moderation, the decisions of an administrator in the audit log. Nothing keeps what happened to the listing itself: when it was
drafted, described, priced, published, suspended, reinstated or verified, and by whom. A host who manages a listing with a team,
a traveller who wants to know what became of their request and an administrator who looks into a complaint each piece it together
from several pages.

## Decision

- **Listings keeps the listing's own facts**: every fact the aggregate records is noted with the account that acted (`by`, the
  caller the behaviour is given; none for what the application or moderation does) and a few details where the fact has them (the
  booking mode, the visibility, a language, a currency, a reason). The repository writes them in `listing_history` with the
  listing, in the same transaction, at the time of the one clock it is given, as Booking writes its history. A listing made before
  gets its drafting and its first publication from what the listing already stores (its drafting is told at its first
  publication, the store knowing no earlier time, and undated for a draft); the rest is kept from now on. The facts that only
  repeat another (an upload link opened or closed, documents discarded with a decision) are not told.
- **`GET /listings/{id}/history`** answers what happened at the listing, newest first: its own facts, each booking's changes of
  state, the reviews of its stays and their replies, its claims, and the reports about it. Listings asks each context through a
  port it owns, answered from that context's read model: `IListingBookingHistories` (Booking), `IListingReviewHistory` (Reviews),
  `IListingClaims` (Support), `IListingReports` (Moderation, whose read model now answers the reports about one thing), `IListingPeople` (Accounts, the names). Two relationships are
  declared for it: Support → Listings and Moderation → Listings, owned port; the others carry new contracts.
- **What each reads is the listing's rule** (`ListingHistoryAudience`, in the domain):
  - an **administrator** reads everything, every author named, the reports included;
  - its **host** (or a manager of its organisation) reads everything but the reports, and Akoste's decisions without who made
    them (« Akoste »); a traveller is named by first name and initial;
  - a **traveller** reads their own stays there only (their bookings and what became of each, their reviews, their claims) and the
    listing suspended, archived or reinstated while they held a booking to come; nothing else;
  - anyone else is refused (`ListingHistoryNotYours`, 403); a listing that does not exist is 404.
- An administrator acting as the host (ADR 125) is recorded as the host, as the rules decide for the host; the audit log keeps
  the acting session.
- The site shows it on one page, `/listing-history/#{id}`, opened from the host's listing, from a traveller's booking and from
  the administration; the MCP tool `get_listing_history` answers the same.

## Consequences

- The listing's own history starts now: what happened before (other than its drafting and first publication) cannot be told.
- The prices of seasons and the discounts are Pricing's, and the nights blocked are Booking's calendar's: they are not in this
  history yet, and would come through the same kind of port.
- Reading a history reads every booking of the listing with its history; it is answered for the latest 500 entries.
