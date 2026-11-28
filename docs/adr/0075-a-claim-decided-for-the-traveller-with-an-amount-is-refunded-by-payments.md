# 75. A claim decided for the traveller with an amount is refunded by Payments, never more than is still refundable

## Context

Request 72 (`conventions/storms/claims-with-money.yaml`): when an administrator agrees with a traveller who paid through OpenStay, the traveller
gets the money back, not only a decision. Support decides a claim (ADR 74) and moves no money; a host's refund and a cancellation's already
move money at the provider, and Payments keeps every refund of a booking (requests 31, 32). The money belongs with Payments, and the claim
shows its refund back to its readers.

## Decision

- A decision for the traveller on a claim the traveller opened carries an amount, in cents, from 1 up to the claim's amount: the amount given,
  or the claim's amount when none is. Every other decision has none, and giving one is refused (`DecidedAmountNotAllowed`). The decision keeps
  it as `decision.amount`.
- Support's policy on the decision, a subscriber to the fact the claim recorded (ADR 74), says a decision for the traveller with an amount to
  Payments as `ClaimRefundDecided` (SharedKernel, `SupportIntegrationEvents`), with the claim's id as the id it announces, the booking, the amount,
  the administrator, the note and the time. The audit policy is unchanged: every decision is still one `AdministratorDecided` entry.
- Payments refunds it as it refunds a host's refund: only when the booking's payment was made through the provider, for what is still
  refundable of what was paid, asked once, and recorded under the claim's id. Payments caps the amount, as it caps a refund of a booking; the
  decision's amount is never the amount paid.
- Support asks Payments what refund a claim's decision made, through the port `IClaimRefunds` it owns, answered from Payments' read model. A
  claim reads with its `refund`: `{ amount, status }`, `status` being `owed` (decided, not yet asked of the provider), `pending` or `refunded`,
  or `null` when no refund was made of its decision.

## Consequences

- The claim's decision for the traveller shows its amount whether or not the booking was paid; the money moves only where it was paid through
  the provider, which the claim's `refund` shows.
- Support keeps no copy of the refund: the claim reads Payments' answer each time.
- The relationships Support → Payments (ClaimRefundDecided) and Payments → Support (ClaimRefunds) are declared in the context map.
- A decision for the host, or rejected, moves nothing, whoever opened the claim, and a host-opened claim decided for the traveller has no amount
  and so no refund: the amount is the traveller's to claim, which the request does not give to the host's side.
