# 165. A stay to pay is told to its host as awaiting its payment until it is paid

Date: 2026-12-17. **Accepted**, by the maintainer, on the report that a host read « réservation confirmée » for a stay that was not
paid yet. Amends ADR 163 (a booking's payment deadline is told to its host and its traveller) and ADR 118 (the notices of a paid stay).

## Context

A stay booked at once is `confirmed` in Booking's model from the moment it is booked: its nights are taken, and it owes its total by
a deadline, after which it lapses (ADR 34, ADR 163). For a host, « confirmée » means the stay will happen: a booking they can count
on. ADR 163 told the host that a stay to pay awaits its payment, but only while time was left to say how much (`payWithinMinutes`),
and in a duration (« 23 heures ») that says nothing once the email is read the next day; a stay whose notice was owed with no time
left fell back to « Nouvelle réservation confirmée ». Elsewhere the host still read « confirmée » for it: in their list of bookings
received, in the setting of their notices and on their device; and the email that told them the stay was paid spoke of the payout,
not of the booking it confirmed.

## Decision

- **« Confirmée » is said to a host only of a stay that is paid, or costs nothing.** Before, it is « en attente de paiement ».
  Booking's model does not change: `confirmed` stays its status, and what the host reads is projected from it and from what is
  already known (the total, `paidAt`).
- The notice of a stay booked at once that costs something carries `awaitingPayment`, the stay's dates, its deadline (`dueBy`) and
  the listing's time zone, whatever time is left: its email, its push and its line in the app say « Nouvelle réservation – en
  attente de paiement », the dates, the deadline as a day and an hour in the listing's time zone (UTC when it is not known) with the
  time left, that the nights are held until then, that there is nothing to do yet, and that the host will be told when it is paid
  (then confirmed) or when it lapses. A notice owed before carries `payWithinMinutes` alone and is read as awaiting too.
- `BookingConfirmed` carries the listing's time zone (`timeZone`, an added optional field, null when the listing cannot be read),
  read by Booking through `IListingTerms.timeZoneOf` when it publishes the fact.
- The notice of a stay paid by card is the confirmation: « Réservation confirmée : le séjour est payé », the stay's dates, then what
  it said of the payout (ADR 118); its line in the app says the same.
- The host's list of bookings received shows « En attente de paiement » for a booking that costs something and has no `paidAt`,
  « Confirmée » once paid (by card or directly) and for a free stay; the setting of the notices names « une nouvelle réservation ».

## Consequences

- A host reads one word for one state everywhere they are told of a booking. The payment-deadline storm's facts, commands and
  policies are unchanged; only what is told of them is.
- A stay paid directly to the host tells them nothing more: they declared it themselves. A stay paid by card is not pushed to the
  device (it was not before); the email and the app say it.
