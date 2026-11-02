# 40. Tourist tax collected: the tax on the booking events, a ledger of the tax per city, and the refunds of it

## Context

Feature 38 (`conventions/storms/tourist-tax-collected.yaml`) lets a host read, for a month, the tourist tax it collected per city, so that
it can remit it. The storm decided one hot spot before the run: the figure comes from the ledger, with the tax each booking event carried.
The storm declares no new context and no new relationship between contexts, so none is made: the tax travels on the booking events Booking
already publishes, and the city comes through a port Payments already owns over Listings.

The tax is a quote line, `for: 'external'`, which request 5 put in the booking's total (`Quote.priceStay`); the host keeps none of it. A
cancellation refunds it in full whoever cancels and whenever (`refundableAmount`, ADR 33); a lapse refunds the whole of a payment taken late
(ADR 32). The host's statement (ADR 37) is the host's money, and reconciliation (ADR 39) compares it with the provider's movements: the
tourist tax is neither, so it has a ledger of its own and touches neither.

## Decision

- **The booking events carry the tax.** `BookingConfirmed` and `BookingRequestAccepted` carry `touristTax`, the external line in cents.
  `BookingCancelled` carries `refundableTax`, the tax part of what the cancellation owes back, which is the tax in full. Both are fields of the
  published language (`SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents.ts`), so the contract grows by them and no more.
- **The city is read through `IListingActors.cityOf`.** Payments reads the listing's city when the booking is confirmed, through the adapter
  over Listings' read side, as the host sees its own listing (the host always sees it). The city is kept on the payment, as it was then: the
  tax is collected for the city the listing was in. No relationship is added: the Listings → Payments link already carries `ListingActors`.
- **The payment keeps the tax and the city.** `Payment.due` takes `city` and `touristTax`; a refund keeps its `tax`, the part of it that is the
  tourist tax. A cancellation's refund carries `min(refundableTax, refund)`; a lapse's, the whole tax, capped at the refund. A host's refund
  carries no tax: a host's own refund is a decision about what the host gives back, and OpenStay does not say that it is the tax.
- **A ledger of the tax, apart from the statement.** `tourist_tax_lines` holds one line per fact, its id naming it, written in the transaction
  of the reaction to it: `tax:<payment>` for the tax a payment collected, when the provider says it succeeded (positive), and
  `tax-refund:<refund>` for the tax a refund gave back, when the provider says it succeeded (negative). A line carries the host, the booking,
  the city and the booking's check-in. The statement and the reconciliation do not read it, so neither changes.
- **The answer.** `GET /hosts/me/tourist-tax?month=YYYY-MM` sums the lines of the signed-in host per city, for the check-ins of the month
  (from its first day up to the first day of the next), and answers only the cities with something collected, in alphabetical order (case
  without weight). A paid booking counts its tax; a booking never paid or lapsed counts nothing; a cancelled one counts what has not been
  given back, and a refund given back counts only once the provider says it succeeded, as the statement does. A month that is not one is
  refused `400`; no one signed in, `401`.

## Consequences

- `payments` gains `city` and `tourist_tax`; `payment_refunds` gains `tax`; `tourist_tax_lines` is new. As before, existing database files are
  recreated (`CREATE TABLE IF NOT EXISTS` does not add columns to a table that exists).
- The published language of Booking grows by `touristTax` and `refundableTax`. A consumer that reads the events by name is unaffected; one that
  checks the payload's exact shape sees the two fields.
- The controller's method is named for what it answers (`collected`), not `show`: the inventory of the trees matches a route to a controller by
  the method's name, and a second `show` would take the statement's route.

## When to revisit

- **A booking whose dates change after it is confirmed keeps the check-in it was confirmed with** (the payment's `check_in` is set once, as the
  payout's is). A tax of a moved stay is attributed to its first month until dates changing is a fact Payments reads.
- **A host's refund that is the tax part of a stay** is not recorded as tax given back. If the product says a host's refund of a stay gives back
  its tax first, the rule belongs in the host's refund, not in the ledger, and it changes the answer.
- **A tax set on a listing after the booking is confirmed** is not the tax the booking carries: the booking keeps the quote's, as request 5 says.
