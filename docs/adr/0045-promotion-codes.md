# 45. Promotion codes: Pricing owns them, and a booking takes one use

## Context

A host gives codes to friends and returning guests: a code of 4 to 20 letters and digits, a percentage off the nights, and a
number of uses. A traveller who gives a code when asking for a quote gets its discount on the nights, as a line of its own.
Feature 42 left a place for it: the discount a stay takes is the largest of the candidates, and `discountOf`
(docs/adr/0044-the-last-minute-discount.md) was to gain a promotion code as one more candidate.

The product's owner decided the hot spot before the code was written (`conventions/storms/promotion-codes.yaml`): a
`PromotionCode` aggregate in Pricing; the booking takes a use through `StayPrices`, behind the code's version check.

## Decision

- **The code is Pricing's.** `PromotionCode` is an aggregate of Pricing, one per code, with its listing, its spelling in capitals,
  its percentage (1 to 50, a whole number), its uses (1 or more) and the uses taken. Its Id is generated in `create()`, which
  records `PromotionCodeCreated`. A spelling a listing already has is refused as taken (`PromotionCodeTaken`, 409), and the
  database refuses a second row of it as well (`UNIQUE (listing_id, code)`).
- **`CreatePromotionCode` and `GetPromotionCodes`.** `POST /listings/{id}/codes` answers `201 { id }`; `GET /listings/{id}/codes`
  lists the codes in the order they were created, with `usesLeft`. Only the listing's host, or a manager of its organisation,
  creates or lists them (the rule of docs/adr/0043-the-extra-guest-fee.md). Pricing asks Listings and Accounts through the ports
  it already owns.
- **Pricing decides whether a code applies.** `discountOf` takes the code as a third candidate, after the standing and the
  last-minute discounts. It is the largest only when it is strictly larger: a code takes the place only when it is larger than
  the other discounts, and on a tie the earlier candidate is kept. `stayPrice` answers the lines and the code whose discount
  applies, or `null`. A code that is not on the listing, or has no use left, refuses the answer (`PromotionCodeNotUsable`).
- **A quote keeps its code.** `QuoteStay` takes an optional `code`. A quote stores the code in capitals only when its discount
  is the one that applied; otherwise its `code` is `null`. `GET /quotes/{id}` gains `code`.
- **A booking takes one use, behind the code's version.** `BookStay` takes a use through Booking's `StayPrices` port
  (`useCode`) when its quote has a code. Pricing's `PostgresPromotionCodeUses` reads the code, takes the use with
  `PromotionCode.use()`, and saves it at its version + 1 (`UPDATE ... WHERE version = ?`); a code with no use left is refused,
  and the booking is refused with it. The use's `PromotionCodeUsed` is recorded by the booking's transaction and published from
  it. A cancelled booking does not give its use back: nothing in the cancellation touches the code.
- **No new context and no new relationship.** Booking already asks Pricing through `StayPrices` (docs/adr/0043, 0044); the
  port now carries the code's price and its use as well. `conventions/domain.yaml` says so in the relationship's reason.

### Where the storm's wording could not be held literally

The storm says the booking takes its use "in its own transaction". A command's attempt already runs in one transaction, and a
second `BEGIN` from inside it would commit the booking's work too, so the use cannot open a transaction of its own. The use is
therefore its own write of the `PromotionCode` aggregate, behind the code's version, inside the booking's attempt. It gives the
same guarantee the storm asks for: the writer turn serialises the attempts, so of two bookings for the last use the second
reads the code the first committed and is refused; and if the booking fails, the use rolls back with it, so a failed
booking takes no use. The product owner's hot spot (which aggregate decides, and that the booking reaches it through
`StayPrices` behind a version) is unchanged.

## Why

The code's uses are a count that must never go below zero, and the rule is about one aggregate: which code exists, how many
uses it has left, and whether a booking may take the last. Putting that in Pricing keeps the discount's terms with the
discount, the same as the extra-guest fee and the last-minute discount. Booking reads the price and takes the use through the
port it owns, so a quote shows what Pricing decided and a booking cannot take a use the code does not have.

## Consequences

- Quotes and bookings already given keep what they showed. A quote's code is kept with it, so a later change to the code does
  not change a quote.
- `ChangeBookingDates` reprices a stay without its code and takes no use: after a change of dates, a booking made with a code is
  priced with the standing and last-minute discounts only. This is a limit of this step, not a rule; see below.
- Codes are case-insensitive: the spelling is stored and sent in capitals.

## When to revisit

- When a booking's code must survive a change of dates, the re-pricing reads the booking's code and takes no second use.
- When a cancelled booking should give its use back, the cancellation takes it through the same port.
