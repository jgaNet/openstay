# 47. A host gives promotion codes, a quote applies one as a candidate for the largest discount, and a booking takes a use in a transaction of Pricing's own

## Context

Feature 43 (`conventions/storms/promotion-codes.yaml`) lets a host give codes to friends and returning guests. A host creates, on a
listing, a code of 4 to 20 letters and digits, case-insensitive and unique on the listing, a percentage from 1 to 50 and a number of
uses of 1 or more. A traveller may give a code when asking for a quote: a code the listing has, with uses left, gives its discount on
the nights as a line of its own, in place of any other discount if it is larger (ADR 46's rule). A code the listing does not have, or
has no use left, refuses the quote. A booking made from a quote with a code takes one use of it; of two bookings made at the same
moment with the last use, only one is made; a cancelled booking does not give its use back. The storm decided, with the product's
owner, that the code is a `PromotionCode` aggregate in Pricing, and that the booking takes a use through `StayPrices` in its own
transaction, behind the code's version check.

The storm adds no context and no relationship: a code is a term of a listing's prices, which Pricing owns (ADR 45), and a quote and a
booking already reach Pricing through `IStayPrices`. What the feature adds to that port is a read of a code and two writes, the take and
the give-back of a use.

## Decision

- **A promotion code is a `PromotionCode` aggregate in Pricing.** It holds the listing, the name (kept in capitals, validated as 4 to
  20 letters and digits by `normaliseCode`), the percentage (`InvalidPromotionCodePercent` outside 1 to 50), the uses (`InvalidPromotionCodeUses`
  below 1) and the uses taken. `create()` validates and records `PromotionCodeCreated`; `use()` takes one use, records `PromotionCodeUsed`,
  and refuses with `PromotionCodeNotAvailable` when no use is left; `giveBackUse()` gives one back and records nothing, as no booking was made.
  `fromSnapshot()` records nothing and throws on corrupted data.
- **Stored in Pricing's `promotion_codes` table** (schema `pricing`), unique on `(listing_id, code)`, ordered by `seq` for the list. A new
  code is inserted once; a use is an `UPDATE ... WHERE id = ? AND version = ?`, so a stale writer is a `ConcurrencyConflictException`. A
  name the listing already has, refused by the insert, is `PromotionCodeExists`.
- **The host creates and lists codes.** `CreatePromotionCode` (`POST /listings/{id}/codes`) and `GetPromotionCodes` (`GET /listings/{id}/codes`)
  are answered by the listing's host or a manager of its organisation, through `IListingHosts`, as the prices are. A command is accepted at once
  with `202 { operationId }`, and its result is the code's `{ id }`, as a quote's is; the list answers 200 with each code's `usesLeft`, and
  a reader who is neither the host nor a manager gets the 404 a listing that is not there gets.
- **A code is a candidate for the largest discount.** `stayDiscount` compares the stay's own discount and the last-minute one, as ADR 46 says,
  and then the code's percentage: the code takes the stay only when it is strictly larger than the largest of the others, and on a tie the others
  are kept. Its line is named `Promotion code`. `stayPricing` returns the lines and whether the code's discount is the one applied.
- **The quote asks Pricing with the code.** `IStayPrices.linesOf` takes the code (or `null`) and returns the lines and the code, in capitals,
  when its discount applied. `PostgresListingPriceQueries.findStayLines` refuses a code the listing does not have, or whose uses are spent, as
  `PromotionCodeNotAvailable`, which Booking's adapter reports as Booking's own refusal. A quote keeps the code only when its discount applied,
  and `GET /quotes/{id}` gains `code`, or `null`.
- **The booking takes the use in a transaction of Pricing's own, before its own transaction begins.** `IStayPrices.takeCodeUse` runs
  `PostgresPromotionCodeUses.take`: it opens a unit of work of its own, reads the code, takes a use, saves it behind the version check, appends
  the `PromotionCodeUsed` event to that unit's outbox, and commits. A conflict is read again and decided again, up to three attempts; the last
  conflict is the refusal, so of two bookings with the last use only the first to write takes it. The booking's transaction holds the write turn
  (ADR 44), so the use cannot be taken inside it: `BookStayCommandHandler.handle` takes the use first, then runs the command as it always did.
- **A booking the command then refuses gives the use back.** `handle` calls `IStayPrices.giveBackCodeUse` when the operation ends in ERROR, in
  a transaction of its own, so a refused booking uses nothing. Nothing is taken when the caller is not signed in, when the quote has no code, or
  when the idempotency key was already booked (the answer is that booking, and it takes no use again).
- **A change of dates does not re-apply the code.** `ChangeBookingDates` prices the new stay with no code, as the listing prices it today; the
  booking keeps the code it was made with, and takes no further use.

## Consequences

- No context and no relationship is added or changed: `conventions/domain.yaml` keeps the Booking → Pricing link (`owned-port`, `IStayPrices`),
  which now also carries a code's read and its two uses. The storm's four owed items are Pricing's commands, queries and events.
- The use is taken before the booking, so a booking can fail after it. The give-back keeps that failure from costing a use. A give-back that itself
  fails (the database is down) leaves a use taken for a booking that was not made: this is a known gap, and the same kind of gap that a crash between
  the two transactions leaves. Both are rare; neither is a double booking.
- The relay of the `PromotionCodeUsed` event is the next relay's: the outbox is relayed after every commit, so it goes out with the booking's own commit.
- A quote's `code` is not re-validated when it is booked: a use is taken then, and a quote that expires in the meantime is refused and gives it back.
- The idempotency check that decides whether a booking takes a use is read before the transaction. Two requests with the same key that arrive together
  can each take a use; the second is answered with the first booking and its use is not given back. The check is kept simple here; a key-scoped use
  would close it.

## When to revisit

When codes can be combined with other discounts, or when a code's discount depends on the guests or the season, the rule of `stayDiscount` changes shape,
and the storm of that feature says so. When a host can change a code's uses or percentage, the aggregate gains a behaviour, and the check of its version
already covers it. When a booking must be refused with its use kept, or when the idempotency race above matters, the take moves into the booking's own
transaction, and the storm that decides it says so.
