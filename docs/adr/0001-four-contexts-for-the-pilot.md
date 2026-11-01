# 1. Four contexts for the pilot, and how they relate

## Context

OpenStay's first ten features (accounts, listings, search, the calendar, quotes, bookings, requests, cancellations, a booking's history, notices to hosts) were stormed with the product's owner before any was written. The session decided the contexts first, since a storm may only name a context that is declared.

## Decision

- **Four contexts**, declared now and empty until a feature needs them: Accounts (generic), Listings (supporting), Booking (core), Notifications (generic). They are described in `conventions/domain.yaml`.
- **Booking owns the calendar.** The rule that no night is booked twice spans the nights a host blocked, the nights a request holds and the nights a booking takes, so all three live in one context, in one aggregate per listing (`ListingCalendar`). Taking nights and creating the booking happen in one transaction, and the calendar's version refuses the second of two travellers.
- **Listings owns the terms:** the description, the prices, the tourist tax, the cancellation policy, the stay limits and the booking mode. Booking reads them through a port it owns (`ListingTerms`), and a quote freezes what it read.
- **Search is Booking's.** It asks Listings for the published listings of a city that take the guests, in the stated order, and keeps those whose calendar can give every night. The dependency goes one way, Booking → Listings.
- **Accounts answers who is a host or a traveller, and an account's email,** through ports the asking context owns (`Hosts` in Listings; `Travellers` and `ContactDetails` in Booking).
- **Notifications owes each host a notice** for a booking confirmed at once or a request, from integration events Booking publishes, and delivers it to the outside service until it is accepted.

The relationships are declared `planned` in the context map until the code carries them.

## Consequences

- Routes under `/listings/{id}/…` are served by whichever context owns the rule: the calendar and the listing's bookings by Booking, the terms by Listings.
- A booking confirmed at once (`BookingConfirmed`) and a request accepted later (`BookingRequestAccepted`) are two facts. Only the first, and a new request, notify the host.

## When to revisit

When seasonal prices or discounts arrive, Pricing may become a context of its own. When professional hosts arrive, Accounts may split. Each is decided in a storm.
