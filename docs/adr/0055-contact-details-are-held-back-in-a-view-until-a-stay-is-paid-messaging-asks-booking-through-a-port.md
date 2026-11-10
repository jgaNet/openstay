# 55. Contact details are held back in a view until a stay is paid; Messaging asks Booking through a port

## Context

Request 53 (`conventions/storms/contact-details-held-back.yaml`) keeps a host and a traveller from agreeing a stay outside OpenStay:
until a booking of the traveller for the listing has been paid, the IBANs, email addresses and phone numbers in a message are shown
as `[hidden]` to everyone but its sender. Whether a stay is paid is Booking's fact (through Payments), not Messaging's.

## Decision

- **Masking is a view.** The message is stored as written. `GetConversation` replaces the contact details of the messages of others
  and shows `masked: true` on each message where something was hidden; a message with nothing to hide, or read by its sender, shows
  its text and `masked: false`.
- **Messaging asks Booking at read time, through `IPaidBookings`**, a port it owns: whether a booking of the traveller for the
  listing has a payment `paid` or `declared`, whichever booking it is and whatever its status now. Once true, every message of the
  conversation shows in full. The port is asked only when a message of someone else holds something to hide. The adapter `PaidBookings`
  answers it from Booking's read model and the payment status Booking shows (`IPaymentStatus`). This is the declared relationship
  Booking → Messaging, which gains the contract `PaidBookings`; no new context and no new link.
- **The patterns are Messaging's own value object**, `ContactDetails` (no shared helper; Reviews has its own rule, feature 61):
  first the IBANs, then the email addresses, then the phone numbers in what is left, each match replaced whole by one `[hidden]`.

## Consequences

- Nothing is stored or migrated; the lift is immediate, earlier messages included.
- A cancelled or refunded paid stay keeps lifting the hold.
