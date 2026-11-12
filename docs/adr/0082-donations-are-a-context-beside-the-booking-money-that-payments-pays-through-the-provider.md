# 82. Donations are a new context, Sustainability, beside the booking money, that Payments pays through the provider

## Context

Request 80 (`conventions/storms/donations.yaml`) lets an account give to OpenStay through the provider, alone or beside one of its own
bookings. OpenStay takes no commission, so a donation is never the price of a stay: it changes no booking's total, payment, refund,
statement, tourist tax or receipt. The storm, decided with the product's owner before the run, placed donations in a new context,
Sustainability, since a gift is neither a booking's nor a payment's to decide: it is the donor's. Payments owns the provider and the
payment of a donation; Sustainability owns the donation and its id.

## Decision

Sustainability is a context of its own, a supporting subdomain. It declares four links, each through the contract the storm named:

- Sustainability says `DonationPledged` to Payments as an integration event, with the donation's id, which Payments opens the provider's
  payment by, once. The id is born in Sustainability and is never made again downstream (DOMAIN-IDENTITY).
- Payments says `DonationPaid` and `DonationFailed` back as integration events, with the same id; Sustainability keeps them on the donation
  through an anti-corruption handler, where paid is final.
- Sustainability asks Payments through the port `DonationPayments` it owns, answered from Payments' read model: the provider's page the
  donor pays at, and whether a provider is configured at all (without one a donation is refused).
- Sustainability asks Booking through the port `TravellerBookings` it owns, answered from Booking's read model: whether a booking named
  with a donation is the donor's own.

A donation is never read by a booking, a statement, a receipt or a report of money paid out: Sustainability's tables hold it alone.

## Consequences

- A donation is refused for a booking that is not the donor's, and without a provider; a donation's name is kept only when it is public.
- A donation reaches Payments once, however often the server restarts (at-least-once delivery with the donation's id as the key).
- A payment of a donation appears in the reconciliation as a movement under its `donation:<id>` reference, and in no booking's figures.
