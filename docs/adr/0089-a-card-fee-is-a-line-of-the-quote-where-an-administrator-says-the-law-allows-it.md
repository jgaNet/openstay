# 89. A card fee is a line of the quote where an administrator says the law allows it

Date: 2026-11-13. Feature 90 (card fees passed on). The storm (`conventions/storms/card-fees-passed-on.yaml`) decided its hot spots
before the run: Regulations says where (the pass-through countries); Pricing adds the line, asking Payments for the provider's
published fee through a port it owns; and Regulations publishes AdministratorDecided on PassThroughCountriesSet (V5).

## Context

Until now the provider's fee was the host's cost everywhere: the traveller paid the total, and the host was paid what was paid, less the
fee, less refunds (ADR 32, ADR 37). In some countries the law lets a merchant pass that cost on to the buyer. An administrator says
which, and for a listing in one of them the fee for paying the booking is the traveller's: a line of the quote, inside the total.

## Decision

- **Regulations holds the countries.** A new aggregate, `PassThroughCountries`, is the one list of the countries where a card fee may be
  passed on: codes of the list a listing's country is one of (request 84), alphabetical, each once, empty until set. Setting it replaces
  it; a code that is not listed is refused by the aggregate (`InvalidPassThroughCountry`), not by the body's schema (API-BODY-SHAPE). It is
  made once and revised after, and saved at the version it was read at (CONC-OPTIMISTIC). `SetFeePassThrough`
  (`PUT /admin/fee-pass-through`) answers at once, as the earlier administrator decisions do (200 with the list, 403, or the rule that refused it); `GetFeePassThrough` (`GET /admin/fee-pass-through`)
  answers `{ countries }`. Only an administrator, whom Accounts decides through the port Regulations already owns, sets or reads it: 403.
- **Each setting is one audit entry.** `PassThroughCountriesSet` is recorded by the aggregate; its policy publishes `AdministratorDecided`
  (`fee-pass-through-set`, subject `fee-pass-through`, no note) through the outbox (ADR 70).
- **Pricing states the line, through two ports it owns.** `IPassThroughCountries` (answered from Regulations' read model) and
  `IProviderFees` (answered by an adapter over Payments' `IProviderFeeSchedule`, which asks the provider's `GET /fees` each time). OpenStay
  keeps no copy of the list or of the schedule. The domain service `CardFees` finds the line: the smallest `c` for which the schedule's fee
  on `t + c` is `c`, `t` being the sum of the quote's other lines, by asking for the fee on `t`, then on `t` plus the last answer, until it
  no longer changes. Another country has no line and the provider is not asked.
- **Booking gives the line and keeps it.** A quote is given with its other lines first; then Booking asks Pricing for the card fee through
  `IStayPrices.cardFeeOf` and the quote takes `{ label: "cardFee", for: "external", amount }`, inside its total. A quote keeps its line, or
  has none, whatever the list says afterwards; the booking made from it keeps the same lines. A change of dates is priced as a quote would
  be today. A provider that does not answer, or none (`PAYMENT_PROVIDER_URL` unset), refuses the quote with the provider's own refusal
  (`PaymentProviderUnavailable`, `PaymentProviderNotConfigured`); a listing in another country is not affected.
- **The line is not tourist tax and is never refunded.** `touristTaxOf` and `refundableOf` leave the `cardFee` line out, whoever cancels.
  The booking's events carry `cardFee`, and Payments keeps it on the payment: its refunds together never exceed what was paid less the line
  (a lapse still refunds the whole), and the host's payout stays what was paid, less the provider's fee (which is the line), less refunds.
- **What follows.** A receipt gains `cardFee` (the payment's line, 0 for a refund), read from the payment. The provider-fee ledger keeps
  whether the booking had the line, and the cost of payments gains `boreByTraveller`: `boreByHost + boreByOpenStay + boreByTraveller = fees`.

## Consequences

- The context map gains two relationships: Regulations → Pricing (`PassThroughCountries`) and Payments → Pricing (`ProviderFees`), both
  owned ports. Regulations → Backoffice carries one action more, `fee-pass-through-set`.
- `IPaymentProvider` gains `fee`; the shared integration events gain `cardFee` (optional) on the booked stay and on the moved booking.
- Revisit if the schedule must be kept for quotes asked while the provider is down (a cached schedule would be a copy that drifts).
