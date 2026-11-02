# 38. Direct payment declared by the host: a state of the payment, never verified

## Context

Some hosts are paid in cash, or by a bank transfer they arrange themselves, so the traveller's money never went through OpenStay
and the provider never said anything about it. Feature 36 (`conventions/storms/direct-payment.yaml`) lets the host of a booking whose
payment is due declare it paid directly. The storm's hot spots were decided before the run: where the state lives, what the lapse does
with it, and who may declare it. The relationship it needs, Payments → Booking by integration event, is declared already (ADR 29); the
contract it carries grows by one event, read from the code.

## Decision

- **A state of the payment, declared, that is never verified.** A payment that is `due` may be declared paid by its listing's host, or a
  manager of the listing's organisation, through `DeclarePaidDirectly`. The payment reads `declared`, and `payment.verified` is `false`.
  `verified` is `true` only for a payment the provider said succeeded, so a payment is never shown as verified on OpenStay's word.
- **Only a due payment is declared.** A declaration of a payment already paid, under way, or declared is refused as the payment not being
  due, as a second `start` is. A payment the traveller started with the provider is not declared under them.
- **The declared payment is not paid through the provider.** `PayBooking` refuses it before the provider is asked, so no provider payment
  is ever started for it. The provider's words about payments do not reach it: it has no provider payment.
- **It does not lapse, and Booking keeps it paid.** `PaymentDeclared` is published as `BookingDeclaredPaid`, in the shared kernel. Booking
  hears it and marks the booking paid with `BookingMarkedPaid`, as for `BookingPaid`, so its lapse, which reads that fact, stops. A declared
  payment whose booking is lapsed by Booking anyway is left declared: a lapse does nothing to it.
- **No payout, and no refund through the provider.** A payout is due only for a payment the provider said paid, so a declared one gives none.
  A refund needs a paid payment, so a host's refund of it is refused. A cancellation of a booking whose payment is declared owes nothing
  through the provider, and the payment stays declared. The statement records only what the provider confirmed, so it has no line for it.
- **Who may declare.** The host of the listing, or a manager of its organisation, through `IListingActors` (ADR 34). A viewer or the
  traveller who sees the booking is refused as not the host (403); anyone who does not see it is told the booking does not exist (404).

## Consequences

- A declared payment is shown as declared with `verified: false`; a screen or another context that needs proof of payment reads `verified`,
  never the status alone.
- `payment.verified` is added to every booking's payment, so a booking's payment has the same shape whatever its status.
- The race between a declaration and a lapse that Booking decides at the same moment is closed by the outbox, as for `BookingPaid`: a
  booking that lapsed before the declaration reached Booking stays lapsed (Booking refuses to mark a lapsed booking paid), and its declared
  payment is not refunded, since nothing was paid through OpenStay. This edge is for the host to settle with the traveller, outside OpenStay.
- No migration: `declared` is a new value of the payment's status column, which is text.

## When to revisit

When OpenStay records the evidence a host gives for a declared payment, or when a declared payment must be refunded to the traveller by
OpenStay's own ledger rather than outside it. Either would add a fact to the payment, not change what `verified` means.
