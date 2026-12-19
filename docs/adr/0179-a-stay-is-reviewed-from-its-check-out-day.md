# 179. A stay is reviewed from its check-out day

Date: 2026-12-19. **Accepted**, by the maintainer: a traveller who has just left wants to review the stay that day. Amends the
opening of the review window of [ADR 59](0059-a-stay-is-reviewed-once-by-its-traveller-in-a-new-context-that-asks-booking-through-a-port.md)
(request 57); its length, its close and the publication of [ADR 60](0060-the-host-reviews-the-guest-in-reviews-and-the-two-reviews-of-a-stay-are-published-together.md) stay.

## Context

ADR 59 opened the window on the day after the check-out. On the check-out day, Booking already reads the stay as `past` (its
last night is over), the assistant's list of what is due proposed both reviews, and Reviews refused them with
`OutsideReviewWindow`: a traveller who had just left was told to review and then refused.

## Decision

- **The review window opens on the check-out day** and closes 14 days after it, its last day included: Booking states that the
  stay took place from its check-out day (`tookPlace`, its check-out on or before the day asked), and Reviews takes the traveller's
  and the host's reviews from that day (`isInReviewWindow`).
- The window still closes, and publishes what is written, on the 15th day after the check-out; two reviews written are published
  together at once, as before.
- The assistant's list of what is due proposes both reviews from the check-out day to the 14th day after it.
- Claims are not changed: they open on the check-in day (feature arrival-held-payout) and read whether the stay began, not whether
  it took place.

## Consequences

- A review may be written on the morning of the departure, before the traveller has actually left; the stay's nights are over,
  and the review is published only with the host's or when the window closes, so neither side reads the other's first.
