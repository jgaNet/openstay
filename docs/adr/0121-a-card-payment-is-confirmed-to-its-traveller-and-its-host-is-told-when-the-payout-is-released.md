# 121. A card payment is confirmed to its traveller, and its host is told when the payout is released at the latest

## Context

ADR 118 tells the host of a stay paid by card that the payment is received and that its payout follows the arrival, without a date;
its traveller is told nothing when they pay. On 6 December 2026 the owner asked for an email when the traveller's payment is made, and
for the date the money is received: a confirmation to the traveller with the amount and the time of the payment, and, in the host's
email, the latest moment the payout is released.

## Decision

- **Booking's `StayPaid` carries the payment's time and the payout's latest release.** `paidAt` is when Booking heard the payment
  was made; `payoutReleasedBy` is the arrival time, read from the listing as the arrival sweeps read it, plus the 24 hours after
  which an arrival is presumed (ADR 118), a rule Booking owns (`arrivalSettledBy`); `timeZone` is the listing's, in which both are
  told. The three fields are added, optional, to the published fact: a listing whose arrival cannot be read leaves the release null.
- **The host's `stay-paid` email names that moment**: if nothing is reported, the payout is released by then at the latest, then
  transferred on the host's payout schedule. A confirmation settles it earlier and a claim holds it, so it is a latest date, not a
  promise of one; the moment the money is transferred is not told here.
- **The traveller is owed a `payment-confirmed` notice** for a stay paid by card: the amount in its currency, when it was received
  (in the listing's time zone, in UTC when it is not known), the stay's days, and a link to the booking where the receipt is. One per
  booking, not switchable: it is the proof of a payment. A stay the host declared paid directly confirms nothing: the platform did
  not receive it.

## Consequences

- A notice of the host owed before this decision has no date and its email reads as before.
- A second email, when the payout is actually transferred, would give the exact date; it is a later decision.
