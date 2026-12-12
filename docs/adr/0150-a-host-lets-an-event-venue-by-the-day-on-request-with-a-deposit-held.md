# 150. A host lets an event venue by the day, on request, with a deposit held on the renter's card

Date: 2026-12-12. **Proposed**, by the maintainer, in the session of the event-venues storm
([`conventions/storms/event-venues.yaml`](../../conventions/storms/event-venues.yaml)). Builds on ADR 144 (free hosting and
the card check), ADR 149 (the relationship Payments → Notifications) and the claims of Support.

## Context

The maintainer asked that hosts be able to let places for gatherings: party halls, reception rooms, any place for an event.
Such a place is let by the day rather than by the night, for many people who mostly do not sleep there, and it is the host's
property that is at risk: a deposit is what the trade expects.

## Decision

- **An event venue is a listing its host declares one** (`SetEventVenue`, `PUT /listings/{param}/event-venue`, Listings,
  `EventVenueSet`), as a free listing is declared free: the calendar, the search, the requests, the payment, the reviews and
  the conversations are those of every listing. It says the people it receives (1 to 10,000), the events it takes from a
  closed list (`GetEventTypes`, `GET /event-types`; `UnknownEventType`, `NoEventTypeTaken`) and the deposit it asks (0 to
  3,000 in the listing's currency, `InvalidDeposit`). It may sleep people: its capacity, and the sleepers follow the rules of
  a let (tourist tax per sleeper and night, registration number, the city's night cap). A venue is never free
  (`VenueIsNotFree`).
- **It is let by the day, 1 to 3 days** (`EventTooLong`), a day being a night of the calendar at the listing's price, and
  **always on request** (`VenueIsOnRequest`): the request names the event (`EventTypeNotTaken`), the people
  (`TooManyAttendees`), the sleepers (`TooManySleepers`) and a message (`IntroductionMissing`).
- **Search finds venues with the homes**, said as venues; the guests a search names are compared to the people received.
- **The deposit is held, never debited** (Payments, aggregate `Deposit`): asked with the booking once the renter's card is
  verified (`CardNotVerified`, ADR 144's check), held by a sweep the day before the event (`DepositHeld`), released by a sweep
  three days after its end (`DepositReleased`). The three days at most keep the hold within the seven days a provider holds an
  amount. A hold that fails (`DepositHoldFailed`) is told to the renter and the host through the existing relationship
  Payments → Notifications; the renter may retry with another card (`RetryDepositHold`), the host may cancel as today or keep
  the event without a deposit (`WaiveDeposit`).
- **The host declares damage, OpenStay decides**: a damage claim in Support (`OpenDamageClaim`,
  `POST /bookings/{param}/damage-claims`), no larger than the deposit (`DamageAboveDeposit`), before its release
  (`DamageClaimTooLate`, `NoDepositHeld`), answered and decided as a claim. Support publishes the amount decided
  (`DepositCaptureDecided`, a new contract of the existing relationship Support → Payments); Payments captures it
  (`DepositCaptured`) and pays it to the host with their next payout.

## Consequences

- No new context and no new relationship: two existing relationships gain a contract each.
- A deposit is the first amount OpenStay holds without debiting; the payment provider port gains a hold, a release and a
  capture.
