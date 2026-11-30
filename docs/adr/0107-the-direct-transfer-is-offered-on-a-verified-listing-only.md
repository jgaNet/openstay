# 107. The direct transfer is offered on a verified listing only: Payments asks Listings through a port it owns, and the refusal says no more

## Context

The session of 29 November 2026 (`conventions/storms/trusted-direct-transfer.yaml`): the commonest scam against a traveller who pays outside
the provider is a false listing with an IBAN. ADR 72 gives the traveller of a due booking the host's bank details and ADR 76 lets them send
a proof of the transfer; both are read and kept whoever the host is. ADR 73 made a listing verified by an administrator, and undone by a
change of its address, Listings' own fact. The storm decided that the money a traveller moves outside the provider is never asked for by a
host nobody has checked, and its last hot spot asked whether that threshold is a rule for every feature; this record is the answer: it is
this feature's, written in Payments.

## Decision

- **The direct transfer is offered on a listing an administrator verified, and on no other.** The booking's listing is the one its payment
  keeps (`Payment.listingId`); whether it is verified is Listings' fact, read when the traveller asks and never copied: a verification lost
  on a change of address (ADR 73) closes the direct transfer again with no fact of its own. Nothing else makes a host trusted enough — not
  the stays already paid through the provider, not a professional declaration (ADR 80). A payment that kept no listing is one nobody has
  checked: not offered either.
- **Payments decides, and asks Listings through a port it owns.** `IListingVerification` (`isVerified(listingId)`,
  `hasVerifiedListing(hostId)`) is a new contract, `ListingVerification`, on the relationship Listings → Payments the map already declares
  (ADR 36, ADR 93), answered by `ListingsVerification` from Listings' read model (`verifiedAt`). Listings keeps the rule of what verifies a
  listing and what undoes it; Payments keeps the rule of what the verification allows. No new relationship, no integration event: the rule
  is read at the moment it is applied.
- **The refusal is named `DirectTransferNotOffered`, for the instructions and for a proof alike, and it says no more.** The traveller
  reads that the direct transfer is not offered on this listing and the payment goes through the provider; not why, so that a new host is
  not named a suspect. `GetPaymentInstructions` refuses it once the instructions exist — the booking's traveller, a payment due, the host's
  details set — and answers `403`, a signed-in caller's named refusal; no details, a payment not due, a lapsed or cancelled booking, and
  anyone else stay a `404`, as ADR 72 says. `SendTransferProof` refuses it once the payment took the proof — the traveller, a payment due,
  a first proof, a file that is one — and before the proof or its bytes are kept, answered at once as its other refusals are (`422`,
  ADR 53); a proof already sent is confirmed, contested and downloaded as ADR 76 says.
- **The host reads it on their bank details.** `GET /hosts/me/bank-details` answers `directTransferOffered`, true when at least one of the
  host's listings is verified, and `directTransferReason`, `no-verified-listing` when it is not and null otherwise; which listing is
  verified is read on the listing itself. The `404` while the host has no details and the `403` to a caller who is not a host stay.
- **The declaration is unchanged** (ADR 40). No money of the traveller moves through it: the risk is in the instructions a traveller
  follows. Paying through the provider is unchanged too: it is the way every other listing is paid.

## Consequences

- A traveller on a listing no administrator verified pays through the provider: the page says so, by name, and offers no IBAN.
- A host whose listing lost its verification by a change of address sees the direct transfer closed on their bank details until an
  administrator checks the listing again; that is the rule, not a fault.
- The end-to-end suites that send a proof or read the instructions make their bookings on a verified listing, with an administrator the
  server is started with (`adminEmails`): a test of the proof is a test of a trusted host.
- The threshold of trust is this feature's. A later feature that opens or closes another thing on the verification reads the same port;
  a later threshold (stays paid, a declaration) is a decision of its own, not a widening of this one.
