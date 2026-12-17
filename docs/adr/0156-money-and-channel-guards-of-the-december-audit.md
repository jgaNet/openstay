# 156. Money and channel guards of the December audit

Date: 2026-12-15. **Accepted**, by the maintainer, as part of the fixes of the security audit of December 2026. Amends ADR 141 (a
payment started before a move owes back a lower total) and ADR 151 (hotels are sold through their channel manager).

## Context

The audit found, in Payments, Booking, Pricing and Distribution:

- The IBAN direct transfers are paid to (ADR 72) changed on a bearer token alone, with nothing said to the host: a stolen session
  redirected every later transfer unseen.
- A booking answered the other party's email from its confirmation, before anything was paid.
- The provider webhook refused a signature older than five minutes, not one dated in the future.
- A promotion code of 4 characters could be guessed at quote time, without bound.
- Distribution's webhook is held by one static key (Channex's Open Channel signs no body): the key alone could price every room at 1
  cent, a `fraction_size` it chose multiplied the price by any power of ten, and an update id was remembered only among the last few.
  Two establishments racing for one property could both be connected.
- A move committed in Booking reaches the payment through the outbox: in between, a payment could be started at the old total, and a
  higher total was then left unpaid (ADR 141).

## Decision

- **Bank details need the host's current password.** `SetBankDetails`, and applying a proposal without an approval, carry the
  password; Payments checks it through a port it owns (`IPasswordConfirmations`), answered by an adapter over Accounts' read model,
  counted in the sign-in attempts, refused `WrongPassword`. The approval path is unchanged. Every change of IBAN records its last four
  characters, and Payments publishes the integration event **`BankDetailsChanged`** (`changeId`, `hostId`, `ibanEnding`,
  `changedAt`), a new contract of the existing Payments → Notifications relationship: Notifications owes the host a security notice,
  email and push, in French or English, always sent.
- **The other party's email is shown once the booking is paid or declared, or owes nothing**, cancelled bookings alike.
- **A provider webhook dated more than five minutes from now, either way, is refused.**
- **A new promotion code is 8 to 20 letters and digits**; existing ones are still read. **Wrong codes are bounded** in Booking's
  domain: 10 a day per traveller and listing, 30 a day for anonymous price reads of a listing, then `TooManyPromotionCodeTries`. The
  count is kept outside the command's transaction, as the sign-in attempts are, since a refused command rolls back its transaction
  (in the database since ADR 159).
- **Distribution:** a partial unique index holds one live connection per (channel, property), a lost race is refused
  `PropertyAlreadyConnected`; a rate outside a tenth to ten times the room type's own nightly price is flagged `priceOutOfBounds` on the
  activity and applied to nothing; `fraction_size` is read for 0 to 3 only; update ids are dated and kept seven days.
- **A payment is asked of the provider only at the total Booking states now** (`IBookingTotals`, over Booking's read model, in
  PayBooking's write-locked transaction): otherwise `PaymentTotalChanged`, and the payment is paid once it has followed the move. A
  higher total is no longer charged at the lower one.

## Consequences

- One integration event in the published language, one notice kind, two named refusals in Payments (`WrongPassword`, `PaymentTotalChanged`), one in Booking (`TooManyPromotionCodeTries`).
- The promotion-code counts and the bank-details password attempts are kept in the database, for every instance and across a restart
  (ADR 159; they lived per process before).
- Duplicate live connections already stored make the index fail to build: they are to be found and disconnected before deploying.
- Proving that a host controls the Channex property they connect is done by [ADR 162](0162-a-channex-property-is-proven-by-a-hotel-code-akoste-draws.md):
  a hotel code Akoste draws per connection, which Channex sends back; it replaces the unique index on the property id.
- A claim refunded after the host's payout was still paid from the platform's balance: it is now owed by the host and deducted from
  their next payouts ([ADR 161](0161-a-refund-made-after-the-payout-is-owed-by-the-host-and-deducted-from-their-next-payouts.md)).
