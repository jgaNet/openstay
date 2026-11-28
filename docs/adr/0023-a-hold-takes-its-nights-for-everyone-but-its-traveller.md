# 23. A hold takes its nights for everyone but its traveller

## Context

Request 20 (holding nights while deciding, `conventions/storms/holds.yaml`) lets a signed-in traveller hold the nights
of a published listing for `HOLD_TTL_SECONDS` (900 when not set). While a hold runs, its nights are taken for everyone
else (quote, booking, hold, block, search, calendar) and stay free for its traveller, who quotes and books them as usual.
A booking of theirs sharing a night uses the hold up. A hold ends when released, used, or past its time. A traveller
holds at most three stays at a time.

The storm decided three hot spots: a hold is its own aggregate, `Hold`, whose nights the `ListingCalendar` takes as a
request's, with an expiry; a hold past its time is free with no sweep, time being a parameter; and the limit of three is
a repository count in a domain service, checked then written, the race between two simultaneous holds accepted. It did
not say how the calendar tells the holder apart, what "refused for everything a quote would refuse" is in the code, nor
what the hold's other nights become when a booking uses it.

No context and no relationship is added: the hold lives in Booking, and reads the listing's terms through the
`IListingTerms` port the Listings → Booking link already carries.

## Decision

- **The calendar keeps who a hold is for.** A night taken by a hold is stored with `heldUntil` (its expiry) and `heldFor`
  (its traveller; a new `held_for` column). `givesEveryNight` and `take` accept an asker, `{ for }`: a night a running
  hold keeps for that asker is free for them, and for nobody else. The search, the calendar's read and a host's block
  name no asker, so they see the nights taken whoever asks. A request's nights and a confirmed booking's carry no
  `heldFor`, so nothing changes for them.
- **Refused as a quote is.** The quote's refusals are drawn out of `Quote.create` into `stayQuotable`, which `Hold.place`
  calls too: the same rule, once. A hold asks whether the nights are free with no asker, so a traveller cannot hold the
  same night twice.
- **How a hold sits in the calendar is a domain service.** `HoldOnCalendar.takeNights` has the calendar take the hold's
  nights until its expiry, for its traveller; `HoldOnCalendar.freeNights` gives them all back. The handlers of
  `HoldNights`, `ReleaseHold` and `BookStay` go through it, so the mapping from a hold to its nights lives in the domain
  once, and the handler of a hold's command speaks to the `Hold`, the aggregate the command is about.
- **The limit is a domain service.** `HoldingLimit` counts the traveller's holds still running through
  `IHoldRepository.countRunningByTraveller` and refuses a fourth with `TooManyHolds`.
- **A booking uses the hold up, whole.** `BookStayCommandHandler` finds the caller's running holds at the listing that
  share a night with the stay; each records `HoldUsed`, and the calendar releases all its nights (`NightsReleased`) before
  it takes the stay's, in the same transaction. A hold's nights the stay does not book are free again at once. The quote
  and the booking ask the calendar `for` the caller, so a quote another traveller was given before the hold is refused
  at booking as `NightsNotAvailable`.
- **Released by its traveller only.** `Hold.releaseBy` refuses anyone else (`HoldNotTheTravellers`) and a hold that has
  ended (`HoldNotRunning`); the calendar releases the nights in the same transaction.
- **Past its time, nobody acts.** The calendar treats a hold past `heldUntil` as free; `GET /v1/holds/mine` lists only
  holds `held` and not yet past their time. The row of an expired hold stays `held` in storage: that is what it was.

## Consequences

- Changing a booking's dates (ADR 22) asks the calendar with no asker: a traveller cannot move a booking into nights they
  hold. The request did not ask for it; it would be one argument if it does.
- Two holds placed at the same instant by one traveller may both pass the limit, as the storm accepted.
