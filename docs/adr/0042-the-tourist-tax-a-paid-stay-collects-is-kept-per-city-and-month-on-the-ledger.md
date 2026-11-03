# 42. The tourist tax a paid stay collects is kept per city on the ledger, read by its check-in month, with the booking's city read once when it is confirmed

## Context

A host remits the tourist tax to their city and needs to know how much they collected (feature 38, `conventions/storms/tourist-tax-collected.yaml`).
The product's owner decided the question before any code: the figure is read from the ledger, with the tax each booking event carried. The tax is the
external line of a quote (ADR 6), refundable in full when a booking is cancelled (ADR 9). It is the city's money, not the host's, so it does not belong
in the host's statement, its balance or the reconciliation (ADR 39, ADR 41).

The storm declares no new context and no new relationship (`links` is empty). The relationships it needs already exist: Booking → Payments carries the
confirmed booking's total in an integration event (ADR 32), and Listings → Payments is an owned port that Payments asks for the role an account holds
on a listing (ADR 36).

## Decision

- **The confirmed booking carries its tourist tax.** `Booking` gives the tax of its stay: the amount of its external line. `BookingConfirmed` (the domain
  event and the integration event), and `BookingRequestAccepted`, carry it as `touristTax`, in cents, frozen with the total. A date change keeps the tax
  it had, as it keeps the total (ADR 32): the check-in moves, the tax does not.
- **The city is read once, when the booking is confirmed.** Payments asks Listings for the city of the listing through `IListingCities`, answered by an
  adapter over Listings' `ITermsOfListings`, which now gives a listing's `city`. `OpenPaymentDueHandler` reads it in the same reaction that opens the
  payment, and the payment keeps `city` and `touristTax`. A listing's later change of city does not move a stay's tax to another city.
- **The tax is written when the provider says the payment is paid, once per booking.** `ApplyPaymentEvent` writes a `tourist_tax_lines` row in the same
  transaction as the payment's paid word (ADR 39). The row is the booking's tax, its city and its check-in day. It is written only when the stay's tax is
  collected: not for a booking lapsed before payment, nor one cancelled before it (their payment is refunded in full, ADR 34, ADR 35), and not for a payment
  stored before its city and tax were kept (ADR 37, nothing is backfilled).
- **The tax is kept apart from the statement.** `tourist_tax_lines` is a table of its own in the ledger's database. The host's statement, its balance, and the
  reconciliation read `ledger_lines` only, and are unchanged.
- **What is collected is the tax less the refunds of its stay, and never less than nothing.** A refund returns the tax first, since the tax is refundable in
  full (ADR 9). The query takes the refund lines of the stay from `ledger_lines` (negative, as ADR 39 writes them), so a refund that the provider has not yet
  confirmed collects nothing back, and the tax of a cancelled stay counts until its refund succeeds.
- **The API.** `GET /v1/hosts/me/tourist-tax?month=YYYY-MM` answers `200 [ { city, collected } ]` for the signed-in host, in alphabetical order of city,
  with only the cities that collected something, from the stays whose check-in is in the month. A caller who is not signed in is `401`; a month that is not a
  real `YYYY-MM` is `400` with a message that names the rule, refused before the ledger is asked.

## Consequences

- Payments gains a table (`tourist_tax_lines`), a port (`IListingCities`) and its adapter, a query (`GetTouristTaxCollected`), a route, and a value object for
  the month. The `payments` table gains two nullable columns, `city` and `tourist_tax`, added on start; a payment stored before has neither and is not counted.
- Listings' `TermsOfListing` gains `city`, read by Booking's adapter too (unchanged there: Booking reads what it needs through its own port).
- The contracts changed on existing relationships: the Booking → Payments integration event carries `touristTax`, and the Listings → Payments owned port
  answers the city of a listing. No relationship is added or removed, and `links` in the storm stays empty.
- A host's partial refund of a paid stay (ADR 36) is read the same way as a cancellation's: the refund returns the tax first. This is the rule as the
  consequence of the tax's refundability; the owner did not decide the partial case, and it is listed below.

## When to revisit

- When the owner decides that a host's partial refund (ADR 36) must not reduce the tax collected, the query takes the cancellation's refunds only.
- When a listing's city must be the city at the moment of the booking's *payment* rather than its confirmation, or a city change must move a stay's tax,
  the city is read elsewhere; today the confirmation is the stay's city.
- When the tax of a stay is to be refunded by a rule other than tax-first (for example, the tax refunded pro rata with the host's lines), the refund's tax
  portion is decided at refund time and stored on the refund, not derived in the query.
