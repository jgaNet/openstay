# 37. A host is paid once per booking, when the stay has begun and the host's account is enabled
> Amended by ADR 118: a payment paid by card is paid out once the stay has begun **and** its arrival is settled (confirmed by the traveller, or presumed 24 hours after the arrival time), and not while a claim on it is undecided.

> Amended by ADR 49: a payout may pay several bookings (a weekly host, once a week), under an id of its own; the booking-level rules here stand for a payout of one booking.

> Amended by ADR 38: a payout the provider failed reads `failed` and gives way to a new payout under the next key, so a booking has one
> live payout at a time, not one payout ever; and `payout.failed` records `PayoutFailed`.

## Context

Feature 33 (the storm `payouts`) pays a host what each stay earned them, through the provider, once per booking. The storm decided two
hot spots before the code: a payout is a Payout aggregate per booking, opened once by the sweep with a key on the booking; and a payout
waits until the host's payout account is enabled (ADR 31). The product asks for three things the storm does not spell out: what is owed
(the total, less the provider's fee, less what was refunded, never more), when (the check-in date has begun, in UTC), and that the payout
reads `pending` until the provider says `payout.paid`.

Everything the payout needs about the stay already comes into Payments: a confirmed or accepted booking carries its host, its listing
and its check-in (`BookedStayPayload`, ADR 32), and Payments keeps them with the payment. So the feature needs no context or relationship
that the map does not declare: the link Booking → Payments and the host question Accounts → Payments (ADR 31) carry it.

## Decision

- **The payment knows its host and its first night.** `Payment` keeps `hostId` and `checkIn` from the booked stay, as it keeps the listing
  (ADR 36). A payment opened before this decision has neither, so it is never paid out: a limit of the data kept before, not a rule.
- **What is owed is the payment's to say.** `Payment.hostPayoutOn(day)` is what was paid, less the provider's fee, less every refund of the
  payment (owed, pending or made, the cancellation's and the host's alike), and zero unless the payment is paid, the stay has begun on
  `day` (YYYY-MM-DD, UTC), and the payment knows its host. A booking refunded in full, a lapsed one included, owes the host nothing.
- **A payout is opened once per booking.** `Payout` is an aggregate with its own id, and the booking is its key: storage refuses a second
  payout for a booking (a unique column), so a sweep that finds the same booking twice opens nothing. The sweep opens a payout `owed`
  only for a paid payment whose stay has begun and whose host's account is enabled (`findPayableToHosts`); a host with no enabled account
  is paid once they have one, because the payment waits in the query, not in a payout.
- **Asked of the provider once, under a key per booking.** The provider is asked for each owed payout to the host's account, with the
  booking as the reference and the key `payout:{bookingId}:{attempt}`. The key is per booking and not per row: a payout owed in a
  transaction a crash rolled back is owed again under the same key, and the provider answers with the payout it already made. The
  provider's answer is checked by the aggregate (account, amount, reference, `pending`), and recorded in the transaction that makes the
  payout pending. `PayoutRequested` is recorded then.
- **Paid by the provider's word only.** `payout.paid` makes a pending payout `paid` and records `PayoutPaid`. `payout.failed` makes a
  pending payout `failed`, and records `PayoutFailed` (ADR 38), where this decision first recorded nothing and reopened the payout.
- **Who lists.** `GET /hosts/me/payouts` answers the host's payouts that the provider accepted, pending or paid, the most recent first,
  each with the booking it pays for in `bookingIds` (one, as a payout is one booking's), its amount in cents, its status and `at`, the
  moment the provider accepted it. A caller who is not a host is refused with 403, as the payout account is (ADR 31).
- **The sweep.** `RequestOwedPayouts` is sent by the jobs timer with the others (`JOBS_INTERVAL_SECONDS`), and runs in a transaction of its
  own, as the refunds sweep does (ADR 34). Each run opens and asks at most 20 payouts.

## Consequences

- No new context and no new relationship: the map is unchanged. The payment's host and check-in come in on the integration events Payments
  already reads (BookingConfirmed, BookingAccepted).
- The sweep's query joins Payments' own `payout_accounts` table, to skip hosts without an enabled account. It is the one place where the
  account's status is read from storage rather than from the aggregate, and it is a read, not a decision.
- A payout's amount is fixed when it is owed. A refund that is owed or made after that is not taken back from the host. ADR 36 lets a host
  refund a paid booking whatever its status, so a refund after the payout is a sum OpenStay pays out and then refunds: a gap this decision
  does not close. It is noted for the product's owner rather than settled here.
- A payout the provider accepted and whose `payout.paid` never arrives stays `pending`: OpenStay does not poll the provider (ADR 31), as
  for payments.
- `bookingIds` is an array in the API, but a payout is one booking's in storage. A payout that pays several bookings at once would be a
  decision of its own, taken again in a storm.

## When to revisit

When a refund made after a payout is owed must be taken back from the host, or refused once the host is paid: that is a change to ADR 36
and a storm of its own. Also when a payout pays more than one booking, or when payments opened before this decision must be paid out.
