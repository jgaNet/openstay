# 73. A listing is verified by an administrator, and a change of its address undoes the verification

## Context

Request 70 (`conventions/storms/listing-verification.yaml`): travellers trust a place more when an administrator has checked that it is where
it says it is, and that check only holds for the address that was checked. The administrators are Accounts' fact (ADR 3, ADR 67), and the
decisions they take are written to the audit log, once each, by Backoffice (ADR 70). The listing is Listings' own fact, so the verification
belongs to Listings, and so does the rule that a change of address undoes it.

The storm's two hot spots were decided before the code: a loss by a change of address is Listings' own rule, in the behaviours that change
the city or the location, and it writes no entry; a verification is announced as `AdministratorDecided` on `ListingVerified`.

## Decision

- **The verification is the listing's.** `Listing.verify(note, administrator, at)` refuses a listing that is archived, and one already
  verified; it records `ListingVerified` with the note, the administrator and the time. A draft may be verified: the verification is about
  the place, not the state.
- **A change of address undoes it, in the behaviour that makes the change.** `describe` clears the verification when the city text changes
  (compared as given: a different spelling is a different address until an administrator checks it again), and `locate` clears it when the
  place is not the one the listing had, including the first placement. The same city, the same place, or any other change keeps it. The loss
  records no event of its own and writes no audit entry: it is not an administrator's decision.
- **Who verifies is Accounts' answer.** `VerifyListing` checks the caller through the port `IAdministrators` in `guard()`, which Listings
  already owns (ADR 3, ADR 67); anyone else is refused as `NotAllowed`, answered `403`. The route is `POST /v1/admin/listings/{id}/verify`
  with `{ note }`, awaited as the other administrators' commands are (ADR 53, ADR 66), and answers `200 { id, verifiedAt }`; a refusal is
  named by its rule, a note outside 1 to 500 characters as `InvalidVerificationNote`, a verified listing as `ListingAlreadyVerified`.
- **The audit log is told by the handler.** `ListingVerifiedHandler` is a reaction to the domain event: in the same transaction as the
  verification it publishes `AdministratorDecided` with `action: 'listing-verified'`, the listing as subject, and the note, the administrator
  and the time. The shared kernel's list of actions gains `listing-verified`; Backoffice keeps the action as a string and needs no change.
- **The domain map carries the link.** The relationship Listings → Backoffice (AdministratorDecided) was declared `planned` by ADR 70 until
  the publishing context carried it. It is carried now: the `planned` flag is removed, and its reason names both the reinstatement and the
  verification.
- **Search shows it and nothing else follows.** Booking's search reads listings through its `ListingTerms` port (ADR 4), so the port's answer
  carries `verified` and `verifiedAt` from Listings' read model, and the search response shows them. The search filters, orders and books a
  verified listing as any other: the port's order and filters are unchanged.
- **Storage.** One nullable column, `verified_at`, added with `ADD COLUMN IF NOT EXISTS` as the later features did; `verified` is read as
  `verified_at` being set. A listing made before it is not verified.

## Consequences

- No new context and no new relationship between contexts: the storm's links (Accounts → Listings for the administrators, Listings →
  Backoffice for the decision) were declared already, and this change carries the second one.
- The ListingTerms port answers two more fields for every listing: an additional contract field, not a new relationship, and Booking
  ignores it in quotes, bookings and holds.
- A host who changes the city of a verified listing sees it unverified and must wait for an administrator; this is the rule, not a fault.
