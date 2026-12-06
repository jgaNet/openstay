# 118. A card payment is paid out once the arrival is settled, and an undecided claim holds it

Date: 2026-12-06. Amends ADR 37 (a host is paid when the stay begins). Builds on ADR 43 (a dispute holds the payout), ADR 40
(paid directly), ADR 74 and ADR 75 (claims and their refunds), and the storm `conventions/storms/arrival-held-payout.yaml`.

## Context

ADR 37 paid the host once the stay had begun, on the check-in day. For a stay paid by card on the platform, the traveller had no
moment to say that they had got in: a door code that did not work, a flat that was not the one shown, was claimed only after
the check-out (request 71), when the host had been paid for days. The session of 2026-12-06 decided that the host's money waits
for the traveller's arrival, without asking anything of a traveller who arrives and says nothing.

## Decision

- **The arrival is settled once**, by Booking: confirmed by the traveller (`POST /bookings/{id}/confirm-arrival`, on the site or
  over MCP), from the check-in day on, or presumed by a sweep 24 hours after the arrival time when nobody confirmed it. The
  arrival time is the check-in day at the hour the house rules the traveller accepted let them arrive from, read in the listing's
  own time zone (the tz database): the one its host side set, else the one found where the listing is placed on the map
  (read from the zones' boundaries, with no outside system), else the main zone of its country. No placing overrides a zone
  its host side set; a host side corrects a zone found at the place by setting its own. A confirmation after the
  presumption, or a second one, is refused (`ArrivalAlreadySettled`). Only a stay paid by card is presumed; the presumption
  reads the check-ins of the last 7 days only, so that a stay that arrived before this decision is not presumed again.
- **Booking says it to Payments as `ArrivalConfirmed`**, `presumed` true or false. Payments releases the payout of the booking's
  payment (`PaymentReleased`). The payout sweep of ADR 37 opens a payout only for a paid payment that is released: the stay has
  begun **and** its arrival is settled.
- **A claim holds the payout while it is undecided.** Support's claim is opened from the check-in day on (it was the day after the
  check-out), up to 14 days after the check-out as before. Support says `ClaimOpened` and `ClaimDecided` (whatever the outcome) to
  Payments, which holds the payout (`PaymentHeld`) and lifts the hold (`PaymentHoldLifted`). A payout owed but not asked yet is
  not asked while a claim holds it, as for a dispute (ADR 43). A claim after the payout was made moves nothing back: a refund the
  decision owes is the platform's, as ADR 75 says.
- **A payment made before this decision reads released**: the column is added with the value 1, and a new payment is written
  unreleased. The hosts already owed are not held back by a fact nobody could record for them.
- **Direct payments are untouched** (ADR 40): Payments makes no payout for them. Their traveller still gets the arrival
  instructions and may confirm the arrival; nothing is presumed.

## Consequences

- A host paid by card is paid at the earliest on the check-in day, when the traveller confirms, and at the latest a day after the
  arrival time plus the next sweep, unless a claim holds the payout.
- The informative email Notifications sends the host when a card payment is received (`StayPaid`) says the payout follows the
  arrival; the email the traveller gets the day before (`ArrivalInstructionsDue`) carries the instructions, or invites them to
  write to the host when there are none.
- Two Booking sweeps join the timer of the jobs, on OpenStay's one clock: the arrival instructions falling due, and the
  presumption.
