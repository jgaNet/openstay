# 48. Weekly payouts: the schedule is on the payout account, a payout may pay several bookings

## Context

Feature 47 lets a host be paid once a week instead of once a booking. The storm (`conventions/storms/weekly-payouts.yaml`) decided
the one hot spot: the schedule lives on the `PayoutAccount` and the payout sweep reads it. No context or relationship is new.

## Decision

- **`PayoutAccount` carries `schedule` (`daily`, the default, or `weekly`) and `weekday`.** `SetPayoutSchedule` (`PUT /hosts/me/payout-schedule`)
  is a command of the host on their own account; the aggregate judges the values (`InvalidPayoutSchedule`, `InvalidPayoutWeekday`) and records
  `PayoutScheduleSet`; the transport checks shapes only. A daily schedule has no weekday (one sent is dropped). A host with no account yet is
  refused (`NoPayoutAccount`, 409): the schedule has nowhere to live until the account is opened. `GET` answers `daily`/`null` for a host who chose nothing.
- **A `Payout` pays one or several bookings.** It holds a line per booking (the booking and its amount) and its amount is their sum. The provider's
  `reference` is the booking's id for a payout of one booking (feature 33 is unchanged) and the payout's own id for several. The provider's webhooks
  find the payout by that reference among the live payouts.
- **A booking is in at most one live payout** (a unique index on `payout_bookings` for live lines; a failed payout releases its lines). This is what
  keeps a schedule change from paying a booking twice, and from skipping one: the pool of a weekly payout is exactly the paid, checked-in bookings no live
  payout pays yet, so a booking skipped on a daily day is taken on the weekday, and a weekly host who turns daily has the pool paid per booking.
- **The sweep decides by the account's schedule.** A daily host: one payout per booking, as before. A weekly host: on their weekday (UTC) one payout of the whole pool,
  on other days nothing is opened. A payout already owed is asked again whatever the day, until the provider takes it. A payout with a booking held by a dispute is
  not asked; a held booking is not put into a new payout.
- **The host's statement** gets a payout line for each booking a payout paid, so the lines still add up per booking.

## Consequences

- The pilot's database has no migrations: `payouts` loses `booking_id` and gains `reference`, `payout_bookings` is new; a database made before is made again.
- A weekly payout that the provider fails gives its bookings back to the pool, and they are paid at the next weekday (or sooner if the host turns daily).
- Revisit if a host should choose before opening an account, or if one held booking should not hold back the rest of a weekly payout.
