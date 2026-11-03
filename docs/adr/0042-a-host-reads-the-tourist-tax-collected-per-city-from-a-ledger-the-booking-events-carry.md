# 42. A host reads the tourist tax collected per city and month from a ledger that the booking events carry the tax into

## Context

Feature 38 (the storm `tourist-tax-collected`) asks that a host, who remits the tourist tax to their city, can read how much they
collected. For a month, per city: the tourist tax (the `external` line of a quote, ADR 6) of the host's bookings paid through the
provider whose check-in falls in that month. A booking cancelled after payment counts only what was not refunded of its tax; a lapsed
or never-paid booking counts nothing; a payment declared by the host (ADR 40) counts nothing either.

The storm decides "From where?" before the code: the ledger, with the tax each booking event carried. Its `links` are empty and it
declares one query, `GetTouristTaxCollected` (a signed-in host, `GET /hosts/me/tourist-tax`), in Payments. So no new context and no new
relationship between contexts are needed: Payments already hears Booking's confirmed, accepted and cancelled facts (ADR 32, ADR 34,
ADR 35), and the tax travels on the same events.

Three facts of the code shape the decision:

- A booking's tax is in its quote's lines (`for: 'external'`, ADR 6), frozen when the quote is given. The booking does not keep its
  city, and Payments keeps neither the city nor the tax.
- A refund carries no line: a refund is an amount, owed, pending or made, and the payment does not say which part of the total it
  takes. A cancellation's refund, however, always takes the tax first (`refundableOf`: the tax is refunded in full, then the rest by the
  policy).
- The statement ledger (ADR 39) is a ledger of the money OpenStay holds for the host, dated by the provider's moment. The tax is money
  collected for the city, not for the host, so it is not a line of that statement and does not change its balance.

## Decision

- **The booking events carry the city and the tax.** `BookedStayPayload` (the shared integration event of the stay) gains `city` and
  `touristTax`, carried by `BookingConfirmed`, `BookingRequested` and `BookingAccepted` (the Booking domain events and their
  translations). The tax is the sum of the quote's `external` lines, in cents, and the city is the listing's city as Booking read it
  when the booking was made (`ListingTerms.city`). A booking keeps its city in a new `bookings.city` column, so a request accepted later
  carries it too.
- **A moved booking's payment follows its new stay.** A booking's dates change only before its payment is started (ADR 22, ADR 32), and
  a payment still due is re-priced to the new total (ADR 32). It is also given the new stay's check-in and tax (`BookingDatesChanged`
  carries both, and `Payment.reprice` takes them with the amount), so that the month and the tax the ledger reads are the stay's. A paid
  payment keeps its check-in and tax, as it keeps its amount.
- **Payments keeps the city and the tax on the payment.** `Payment.due` takes them and the payment stores them (`payments.city`,
  `payments.tourist_tax`, migrated once). The payment is what Payments already keys by the booking, the host and the check-in.
- **The ledger is a read model of the tax, one row per payment.** `tourist_tax_collected` holds the payment, the booking, the host, the
  city, the check-in, the tax and the part of the tax the provider has confirmed refunded. It is written by the provider-event handler
  (`ApplyPaymentEvent`) in the transaction that applies the webhook, through `ITouristTaxLedger` (ADR 39, ADR 29): on `payment.succeeded`
  the payment gets its row; on `refund.succeeded` the row's refunded part moves. Nothing else writes it, and a rolled-back webhook leaves
  no row.
- **A payment is counted only when the provider says it is paid.** A declared payment is never paid by the provider and never reaches the
  ledger (ADR 40). A payment still due, lapsed before its money came in, or with no city, no host, no check-in or no tax, has no row.
- **A lapsed payment that is paid late is never collected.** Its late money is refunded in full (ADR 34), so the row is not written at all.
  A payment collected before a later lapse keeps its row, and its refunds take the tax off it.
- **The tax is refunded first.** The refunded part of the tax is the smaller of the tax and the refunds the provider confirmed, the tax
  taken off before the rest. This is how a cancellation's refund always works (`refundableOf`), so a cancelled booking's tax counts for
  nothing once its refund is confirmed. A host's partial refund is taken the same way: the provider's refund carries no line, and the tax
  comes off first, which is an assumption and is recorded here as one.
- **Refunds count once confirmed.** A refund owed or pending does not move the row, as the statement ledger does not show a pending
  refund (ADR 39): the tax stays counted until the provider says it was refunded.
- **The query.** `GetTouristTaxCollected` answers a signed-in host with `200 [ { city, collected } ]`, for the stays of their listings
  (the payment's host) whose check-in falls in `month` (`YYYY-MM`, a day range from its first day up to the next month's, not included).
  The cities are in alphabetical order without regard to case, then by name, and only those with something collected are listed. A caller
  who is not a host is `403`, as for the statement (ADR 39); anonymous is `401`; a month that is not `YYYY-MM` is `400`, from the domain
  (`TouristTaxMonth`), not the transport schema.

## Consequences

- A database created before this decision holds no city for its bookings and payments, and no tax: their tax is counted for no city, and
  the ledger starts from the payments confirmed after the change. The history cannot be dated by city from the stored data (a booking keeps
  its quote's tax, but not its city), so it is not guessed; this is the same limit the statement has for facts before ADR 39.
- The city a booking carries is the listing's city when the booking is made, not when the stay begins. A listing that changes its city
  later keeps the city its bookings were made in; the tax of an existing stay is the tax the quote froze (ADR 6).
- Declared payments (ADR 40) never count. A host who declares a stay paid is not paid into the city's tax by OpenStay, so it reads as
  nothing here, which is the product's choice: what the provider did not confirm is not what OpenStay collected.
- The ledger keeps one row per payment, not one line per fact as the statement does. A fact the provider sends twice writes the same row.
- The tax is per city and per month of check-in, so a stay that spans two months is counted in the month it checks in, and a stay
  cancelled after its month has passed is still counted there until its refund is confirmed.

## When to revisit

When a refund must say which part of the total it takes (then the tax is refunded by its own line, and the first-refunded assumption
goes). When a city's tax must be frozen on the listing and not on the booking's stay. When the city is the one of the stay and not the
one of the booking's listing. When the host's tax must be read in the host's own time zone, as the statement's days are read in UTC.
