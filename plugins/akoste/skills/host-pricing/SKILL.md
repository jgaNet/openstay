---
name: host-pricing
description: Set what a host's nights cost and which stays they take on Akoste — the price of a season or of given nights, long-stay and last-minute discounts, promotion codes, the extra guest fee, the shortest and longest stay, the days a stay may start or end, the notice and how far ahead — and keep the stays let elsewhere in the calendar. Use when a host asks to change prices, discounts or stay rules, or to record a stay let by phone or on another site.
---

The caller must be the listing's host, or a manager of its organisation. Every amount is in the minor unit of the
listing's currency: €120 a night is `nightlyPrice` 12000. Ranges are `from` included and `to` excluded, YYYY-MM-DD:
the nights of 1 to 8 July are `from` 2027-07-01, `to` 2027-07-08. Say back what you are about to set, with its dates
and amounts, before you set it; a price you suggest is a proposal the host agrees to first.

## Reading first

- `get_nightly_prices` reads the price of each night of a range, as a season or the host set it, before discounts.
- `get_host_occupancy` gives every listing's nights booked, blocked and free over a range; `show_host_dashboard`
  shows the same with the requests, arrivals and payments due, where the client renders views.
- `show_availability` shows a listing's nights as a calendar.
- `get_booking_sources` says where the year's bookings came from (the host's page, the widget on their site,
  Akoste's search, an assistant, a link).

## Prices

- A season: `set_seasonal_price` for one listing; `set_seasonal_price_in_listings` for the same season at several
  of the host's listings at once; `clear_seasonal_prices` puts a range back to the listing's own price.
- Given nights: `set_nightly_prices`, a list of dates and prices; a night left out keeps its price.
- The base price, the cleaning fee and the cancellation policy are the listing's description: `describe_listing`.
- `set_extra_guest_fee`: a fee per extra guest and night, from a given guest.

## Discounts and codes

- `set_discounts`: a weekly percent from 7 nights and a monthly one from 28 (0 to 50; the larger applies, never both).
- `set_last_minute_discount`: a percent off a stay quoted within a number of days of its arrival.
- `create_promotion_code` and `get_promotion_codes`: a code a traveller gives when quoting, a percent off the
  nights, and how many uses it has.

A discount changes the quotes made after it, never a booking already made.

## Which stays the listing takes

- `set_stay_limits`: the shortest and the longest stay, in nights.
- `set_arrival_days`: the weekdays a stay may start and end on.
- `set_booking_window`: the fewest days of notice, and how far ahead a stay may start.
- `set_night_restrictions`: for some nights, the least stay arriving on each, and the days no stay may arrive or
  leave. A restriction left out keeps what each night had.
- `set_booking_mode`: booked at once, or on request.

## Stays let elsewhere

A stay the host let by phone, directly or on another site takes its nights in the calendar too, so that nobody books
them here.

- `record_outside_stay` records one by hand: its nights, and if the host says so its channel, the guest's name, the
  guests, the amount and notes. Nights already taken refuse it by name.
- `get_outside_stays` lists them, the hand-recorded ones and those imported from the listing's outside calendars
  (`link_outside_calendars`); `complete_outside_stay` adds what the host knows about one; `cancel_outside_stay`
  frees the nights of a hand-recorded one (an imported one ends when its event leaves its calendar).
- `get_outside_earnings` adds up what the host said those stays were let for; it is never money Akoste moved.
- The tourist tax of those stays: `set_channel_tourist_tax` says which channels collect it for the host, and
  `get_tourist_tax_to_declare` what is left to declare, by city and month.
