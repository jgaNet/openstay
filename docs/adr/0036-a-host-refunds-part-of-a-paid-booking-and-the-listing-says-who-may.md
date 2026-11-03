# 36. A host refunds part of a paid booking through the provider, and Listings says who may

## Context

A host may give money back of their own accord: a broken shower, a day lost to a storm (feature 32 of the J4 session). Until now a
payment had one refund at most, the one a lapse or a cancellation owes (ADR 34, ADR 35), held in the payment's own columns. ADR 35
said when that would stop being enough: when a host refunds part of a booking, the payment has more than one refund, each with its own
provider id and amount, and "what is left" is what is left of the payment less every refund. The storm for the feature
(`conventions/storms/host-refunds.yaml`) decided the two questions: the payment holds what was refunded and refuses more, its version
check refusing the second of two at once; and who may refund is asked of Listings through a port Payments owns, declared as
Listings → Payments. The relationship was already declared `planned` in the context map, for features 32 and 36.

## Decision

- **A payment holds its refunds.** A refund is a row of its own, in Payments' store, held by the payment aggregate in the order they were
  made. The lapse and the cancellation refunds of ADR 34 and ADR 35 are the first refunds of their kind, with no account as their refunder
  (`by` is null); a host's refund is kind `host`, with the account that made it. The automatic refunds keep their rules: owed once the
  payment is paid, never more than what is left, and once per payment.
- **What is refunded never exceeds what was paid, counting every refund the payment holds.** The aggregate refuses a host's refund when
  the refunds together, owed, pending or refunded, would be more than the payment's amount, and when the booking is not paid. A refund
  is at least one whole cent, and its reason is 1 to 200 characters after trimming; the domain refuses both, not the transport. Two
  refunds made at the same moment read the same version: the first saved wins, and the second is re-read and re-decided by the command
  handler's retry, so only what still fits is owed (ADR 8).
- **A host's refund is owed, then asked.** The command records `RefundOwed` with the refund's id, as a lapse does. The sweep that asks
  the provider (ADR 34) asks for each owed refund, under its own key (`refund:<refund id>:<ask>`), with the booking as its reference. A
  refused or failed refund is asked again; `refund.succeeded` makes that refund refunded. The provider's id is kept on the refund it
  answers, so a word about one refund never moves another.
- **Who may refund, and who may read, is Listings' fact.** Listings owns the listing, its host and the membership of its organisation, so
  it answers the role an account holds on a listing: `host`, `manager`, `viewer`, or nothing (`IActorsOfListings`, built from its terms and
  Accounts' membership, read at each ask). Payments owns the port it asks through (`IListingActors`), answered by an adapter over Listings'
  read port. A host or a manager refunds; a payer or a viewer who may not refund is told so; a stranger is told there is no payment. A
  booking's refunds are read by its traveller and by anyone whose role on the listing is set, and by nobody else, who is told it is not
  found (ADR 7).
- **The booking's listing reaches Payments with the booking.** `BookingConfirmed` in the shared kernel gains the listing, as a booking's fact
  carries it already, and Payments keeps it on the payment it opens. This is a change of the published words between Booking and Payments
  (ADR 32), additive, and the map carries it under the same link.
- **The API.** `POST /bookings/:id/refunds` `{ amount, reason }` is accepted with `202 { operationId }`, and the operation's result is the
  refund's id. `GET /bookings/:id/refunds` answers `200` with every refund of the booking, oldest first, each with `id`, `amount`, `reason`,
  `by`, `status` (`owed`, `pending` or `refunded`) and `at`. A booking with no payment is not found; so is a booking its reader may not see.

## Consequences

- The payment's refund slot is replaced by a table of refunds, `payment_refunds`, written with the payment after its version check passes,
  in the handler's transaction. The refund columns of the first version are no longer written. A refund stored before this decision is moved
  once into the table, and its time is the time of the move, since the first version kept none. The booking's `refund` still reads the
  automatic refund, as before; `payment.refunded` is the sum of the refunds that succeeded, host refunds included.
- A payment stored before this decision names no listing, so a host or a manager cannot refund it and only its traveller reads its refunds.
  Nothing backfills it: the listing is a booking's fact, and a migration that reads Booking's rows must be decided on its own.
- The sweep's idempotency key changes shape: it is the refund's id, not the payment's. A refund asked before this decision is not asked again.
- The map's link Listings → Payments is carried by the code and no longer `planned`. Its contract is `IListingActors`, read by Payments from
  Listings' `IActorsOfListings`.

## When to revisit

When a refund must be told to its traveller, that is a reaction to `RefundSucceeded` in Notifications. When a payment's refunds must be
reconciled with the provider's ledger, or a dispute takes a refund back (features 37 and 39), the refunds leave the payment's table for the
ledger of their own. When the store moves to PostgreSQL (feature 40), the refunds table moves with the payments.
