# 36. A host refunds part of a paid booking, and Payments asks Listings who may

## Context

Feature 32 (the storm `host-refunds`) lets the host of a listing, or a manager of its organisation, refund a paid booking any amount of
at least 1 cent, with a reason of 1 to 200 characters, whatever the booking's status. All the refunds of a booking together, the
cancellation's and the host's, never exceed what was paid, and the second of two refunds made at the same moment is refused when
together they would be more. Each refund is asked of the provider as ADR 34 and ADR 35 ask it: `owed`, then `pending`, then `refunded`,
and asked again when the provider refuses it.

Until now a payment held one refund (ADR 34, ADR 35): a whole payment for a lapse, what a cancellation owes back for a cancellation.
A second refund does not fit in one slot. The storm decided two hot spots before the code: the Payment holds what was refunded and
refuses more, and its version check refuses the second of two at once; and who may refund is Listings' fact, asked by Payments through
a port Payments owns (`ListingActors`), declared as the relationship Listings → Payments. ADR 26 and ADR 27 already let a context ask
another's read model through its own port.

## Decision

- **The payment holds its refunds.** `Payment` keeps every refund of what was paid, oldest first, each with an id the aggregate
  generates, an amount, a reason, the account that refunded it (`by`, null for the refund a cancellation or a lapse owes), its status,
  the provider's id and the moment it was owed. A refund is never more than what is left of the amount paid: a host's refund is refused
  past it (`RefundExceedsPaid`), and a cancellation or a lapse owes what is left. A host's refund is refused unless the payment is paid
  (`PaymentNotPaid`), and a refund's amount and reason are checked by the aggregate (`InvalidRefundAmount`, `InvalidRefundReason`).
- **Each refund is settled on its own.** A provider answer is matched to its refund by the provider's id; an answer with no known id
  is matched to the refund it is for by amount. The sweep asks the provider for each refund owed, under that refund's key, and records
  the provider's answer in the transaction that makes the refund pending.
- **Who may is Listings' fact, asked through a port Payments owns.** `IListingActors` answers `managesListing` (the host, or an owner or
  manager of the organisation the listing is in: who refunds) and `seesListing` (the host, or any member of that organisation: who reads
  the refunds, as Booking reads a booking). Its adapter, `ListingsActors`, is in Payments' Infrastructure and reads Listings' read model
  and Accounts' organisations; Listings keeps its own rules and changes nothing. The map's relationship Listings → Payments is no longer
  planned: the code carries it.
- **The payment knows its listing.** A booking's payment is opened from the booked stay, which carries the listing (`BookedStayPayload`),
  and records it. A payment opened before this decision has none, so only its traveller reads its refunds and no host refunds it: a
  limit of the data kept before, not a rule.
- **Commands and queries.** `RefundBooking` is a command on the booking's payment; its operation answers `{ id }`, the refund's id, as the
  other operations answer their results (`GET /v1/operations/{operationId}`), and it records `RefundOwed`. `GET /bookings/{id}/refunds`
  answers the refunds, oldest first, with `by` null for the cancellation's. A caller who may not read the booking is refused as the
  booking is not found, as Booking refuses it; a booking that owes no payment has no refunds and answers `[]`.
- **Storage.** Refunds are a table of their own, `payment_refunds`, one row each; a refund is never deleted and its amount never changes.
  The single-refund columns of `payments` are moved into it once, when the table is created, and written no more. Nothing reads them.

## Consequences

- A refund owed by a host is asked of the provider by the same sweep as the refunds ADR 34 and ADR 35 owe, under a key per refund.
- The never-more-than-paid bound holds in the aggregate and across two writers by the version check (ADR 16 and the conflict rule):
  the second of two is decided again on what the first wrote, and refused.
- Payments reads Listings and Accounts through their read models only; the link is one more owned port, and it is the only new link
  between two contexts.
- A payment opened before this decision cannot be refunded by a host until it is given a listing; that is a known gap in old data.
