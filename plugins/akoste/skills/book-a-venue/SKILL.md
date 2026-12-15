---
name: book-a-venue
description: Find and book a venue on Akoste for an event — a wedding, a birthday, a family party, a seminar, an association's party, a concert — by the day, always on request to its host, with the deposit some venues hold on the renter's card. Use when someone looks for a place to hold an event rather than a place to sleep, or asks about a venue's deposit.
---

A venue is let by the day, for 1 to 3 days, and always on request: the host accepts or declines. It takes the events
its host chose, may sleep some people, and may ask a deposit held on the renter's card the day before the event and
released three days after it. Amounts are in the minor unit of the currency.

## Finding one

1. Ask what the event is, the day or days, how many people come, and where. `get_event_types` gives the events a
   venue may take, with their labels; use their names, never one of your own.
2. `search_accommodations` with `venues` and `eventType` (and the city or area, the dates, the guests);
   `show_search_results` shows the same as cards. A venue's page (`get_accommodation_details`,
   `show_listing_preview`) says how many attendees it receives, how many it sleeps, the events it takes and its
   deposit.
3. `calculate_total_price` prices the days, without an account. Say the deposit apart: it is held, not paid, and
   comes back unless the host claims a damage.

## Asking for it

1. A deposit needs a verified card first: `verify_card` gives the page where the renter verifies it themselves
   (never charged), and `get_card_check` says when it is done.
2. `create_booking_quote` for the days and the guests; show the person the quote (`show_quote`).
3. `request_approval` with `operation` `"BookStay"`, `intentionId` the quote's id, its `digest`, `expiresAt` its
   `validUntil`, and `arguments` carrying `eventType` — the event the venue was found for. Without it the request is
   refused (`EventTypeNotTaken`). Hand the person the link, then `wait_for_approval`; granting sends the request,
   and `confirm_booking` with the `approvalId` reads it.
4. The host accepts or declines; once accepted, the renter pays as for any stay (see the booking skill).

## Around the event

`get_deposit` says where the deposit is (requested, held, released, waived, captured) and the days it is held and
released. A hold that failed is asked again with `retry_deposit_hold` once another card is verified. A damage the host
claims against it is decided by an administrator; never promise the outcome.
