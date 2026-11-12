# 84. A month's payment costs are read from the provider's successes and the direct declarations, both kept at OpenStay's clock

## Context

Request 83 (`conventions/storms/payment-costs.yaml`) lets an administrator read, month by month, what the provider took, on which
payments, and who bore the fee: what the payments through the provider that succeeded in the month took and what their fees were, split
between the host (a booking's fee, which comes off what the host is paid) and OpenStay (a donation's fee), and the bookings the host declared
paid directly, which carry no fee. The storm, decided with the product's owner before the run, placed the figures in Payments: its ledger
already knows who bore each fee, since a booking's payment and a donation's payment are told apart when the provider says they succeeded.
Accounts already answers whether the caller is an administrator through the port Payments owns (ADR 41), so the storm declares no new context
and no new relationship. The feature needs neither, and no architecture decision is taken beyond the ledgers below.

Feature 82 (ADR 83) already keeps one line per payment that succeeded, `provider_fees`, at OpenStay's clock, for the transparency figures of
Sustainability. It kept only the fee, and only when the fee was above zero, and it did not say whether the payment was a booking's or a
donation's. A month's payment costs need the amount each payment took, the kind of payment, and a zero fee to count as a payment.

## Decision

**The provider's successes are one ledger, kept at OpenStay's clock.** `provider_fees` is the ledger of every payment through the provider
that succeeded. Each line keeps the provider's fact (`provider-fee:<payment id>`, so a repeated webhook counts once), the kind (`booking` or
`donation`), what the provider took (`took`), the fee the provider gave (`amount`, feature 82's name for it), and the moment OpenStay learned
of it. It is written in the transaction that makes the payment paid, for every success, a zero fee included. The columns are added with
`ADD COLUMN IF NOT EXISTS`, as the payments table was extended before. Feature 82's fee total is unchanged, since a zero fee adds nothing to it.

**Direct declarations are one ledger, kept at OpenStay's clock.** `direct_payments` keeps one line per booking the host declared paid directly,
with the amount and the moment of the declaration. Both ways of declaring write it, in the same transaction as the declaration: the host's
declaration (request 36) by `DeclarePaidDirectlyCommandHandler`, and a confirmed transfer (request 73) by `ConfirmTransferCommandHandler`. A
booking is written once, with `ON CONFLICT DO NOTHING`, so a second declaration keeps its first moment. A payment declared directly is never
paid through the provider (a due payment is the only one that can be declared, and a paid or under-way one cannot be), so the two ledgers do
not count one booking twice.

**Who bears a fee is the kind.** A booking's fee is borne by its host and a donation's by OpenStay, so `boreByHost` is the fees of the booking
lines and `boreByOpenStay` the fees of the donation lines, and `fees` is their sum. A booking's line stays its host's whatever the booking does
afterwards: a cancellation, a lapse or a refund changes no line, since a refund gives no fee back and the lines are never removed.

**Months are read in UTC, by OpenStay's clock.** The month is `YYYY-MM`, from its first day up to the first day of the next month, both written
as the ledgers keep their moments (`from <= at < to` as text). A month with nothing reads zeros. The query reads only: the moments are written
by the commands, at the clock passed in from the wiring, so the query takes no clock.

**Only an administrator reads the costs**, through the port `IAdministrators` Payments already owns. A caller who is not one is refused with
`NotAnAdministrator`, answered `403`; a month that is not a month is `InvalidPaymentCostsMonth`, answered `400`; no sign-in is `401`.

**Payments has its own month.** Sustainability's `Month` is not imported, since a context's domain never imports another context: the same rule is
written again in Payments, as `PaymentCostsMonth`, with its own exception.

## Consequences

- The ledger changed shape in place: a `provider_fees` line written before this feature has no kind and no took. It still counts in feature 82's
  fee total, but in no month of the payment costs, which lists only lines with a kind. No count or amount is invented for the past; the
  payments of a deployment before this feature are not counted in the split.
- A payment that failed, one still under way and a refund write nothing to either ledger, so they count nothing, as the storm says.
- Feature 82's transparency figures and the statement, earnings and reconciliation are untouched: they keep their own times and sums.
- `fees` of the direct figures is always zero, which is the storm's decision: OpenStay sees no fee for money it never handled.
- A new relationship is not needed: the link Accounts → Payments for administrators is already declared (ADR 41, and the domain map).
- Revisit if a month must count a direct declaration by the moment the money arrived rather than the moment it was declared: the direct ledger
  would then need the transfer's confirmation time, which is kept already on the payment as its `transfer_decided_at`.
