# 47. A promotion code is Pricing's, and a booking takes its use in its own transaction

## Context

A host gives codes to friends and returning guests: a code on a listing, 4 to 20 letters and digits, a percentage from 1 to 50 and a
number of uses. A traveller may give one when asking for a quote; a quote with a code that has a use left takes its discount when it is
the largest, and keeps the code; a booking made from that quote takes one use, and the last use cannot be taken twice (feature 43,
`conventions/storms/promotion-codes.yaml`). The product's owner decided before any code that the code's uses are the question the
storm had to answer, and that the booking takes a use through `StayPrices` in its own transaction, behind the code's version check.

Prices are Pricing's (ADR 45, ADR 46), so the code is too: it is a term of a listing's price, created and listed by the listing's host or a
manager of its organisation, read by a quote through the port Booking already owns, and used by a booking through the same port. No new
context and no new relationship: Pricing → Booking (StayPrices, ADR 45) and Listings → Pricing (ListingHosts, ADR 45) carry it, and the
context map says so.

## Decision

- **A `PromotionCode` aggregate in Pricing.** One per code, with its own identity, keyed by its listing and its text. Its text is kept in
  capitals (`PromotionCodeText`, case-insensitive, 4 to 20 letters and digits); its percentage and uses are a value object
  (`PromotionCodeOffer`, 1 to 50 and 1 or more). The number of uses left is the uses less those taken, and it never goes below zero.
  `create()` records `PromotionCodeCreatedEvent`; `useOnce()` takes one use, records `PromotionCodeUsedEvent`, and is refused with
  `PromotionCodeNoUseLeft` when none is left. A text taken on the listing, in any case, is refused with `PromotionCodeTaken`, and the
  database holds the same rule (`UNIQUE (listing_id, code)`).
- **Who.** `CreatePromotionCode` (`POST /v1/listings/{id}/codes`) and `GetPromotionCodes` (`GET /v1/listings/{id}/codes`) follow ADR 45
  and ADR 46: only the listing's host or a manager of its organisation; a stranger, or a listing nobody knows, is told it does not exist,
  and a viewer is refused with `NotTheHost`. The list is in the order the codes were created, with the uses left.
- **On the quote.** Booking asks Pricing through `StayPrices`, which gains `promotionCodeOf(listingId, code)`, answered over Pricing's read
  port `IPromotionCodeTerms` (its text, its percentage and its uses left, read when the quote is given, never cached). A code the listing
  does not have, or one with no use left, refuses the quote with `PromotionCodeNotUsable`. A code is one more candidate for the one
  discount a stay takes (ADR 20, ADR 46), named `Promotion code discount`, and the largest wins; on a tie the earlier candidate does, so
  the code is last. The quote keeps the code in capitals only when its discount is the one it applied; otherwise its `code` is `null`.
  `GET /v1/quotes/{id}` gains `code`.
- **On the booking: the use, in the booking's own transaction.** `BookStay` takes the quote's code's use through `StayPrices.usePromotionCode`
  (Pricing's write port `IPromotionCodeUses`), last among its writes, in the same transaction as the booking, the calendar and the holds.
  The code is loaded, the aggregate decides, and the row is saved behind its version (`UPDATE ... WHERE version = ?`); a conflict is a
  `ConcurrencyConflictException`, which the base handler answers by running the booking again from a fresh read (ADR 25). A refused use
  (no use left) is the booking's refusal, and it rolls back what the booking wrote. Its event is appended to the same outbox as the
  booking's, so it is published only if the booking is.
- **A cancelled booking does not give its use back.** Cancelling changes nothing in Pricing.
- **Storage.** The `pricing` schema gains `promotion_codes` (one row per code, `version` for the write check); the `booking` schema's
  `quotes` gains a nullable `promotion_code`, added to an older database by `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. A quote made before
  codes has none.
- **Wiring.** Pricing's wiring exports the read port `promotionCodeTerms` and the write port `promotionCodeUses` beside its others; Booking
  imports them from Pricing's module file, which imports neither Booking nor Listings, as ADR 45 requires.

## Why the use is in the booking's transaction, not a transaction of its own

The storm's words are "the booking takes a use … in its own transaction". Read as the booking's own transaction, which is the reading taken
here: the use is part of the booking, so a refused use refuses the booking and a booking that fails takes no use with it. A separate
transaction was tried and not kept. The database serialises transactions in one process (`PostgresDatabase.begin()` waits for the one open
before it), so a transaction opened inside a booking's would wait for the booking's own and never end. That is also why a reaction runs
after the commit of the fact it reacts to, never inside it.

## Consequences

- **Two bookings for the last use.** The transactions of the process run one after another, so the second finds no use left and is refused
  (`PromotionCodeNoUseLeft`); the version check holds even if they did not run one after another, and the base handler reads again on the
  conflict, so the third attempt answers the refusal. Covered by the e2e suite.
- **A price changed after a quote.** A quote keeps its code and its discount as they were given (a quote is frozen); a booking made from it
  takes a use of the code as it is then. A quote given with a code that has one use left is booked by one traveller; a second quote for the
  same code asks again, and is refused when no use is left.
- **Moving a booking's dates does not apply a code.** A changed booking's new quote asks for no code, so its price is the one the stay
  costs without it. This is a product choice the storm did not make; it is recorded here and can change with a feature of its own.
- **Codes are not searched.** A search does not price a stay (ADR 19, ADR 20), so a code does not change a search's filters or order.
- **Listings' `GET /v1/listings/{id}` does not show codes**: a host reads them from `GET /v1/listings/{id}/codes`.

## When to revisit

When codes must stack with another discount, the storm for it is written first; the largest-only rule of ADR 46 would change. When a
booking's dates may apply a code again, the use would be keyed to the booking, not the quote.
