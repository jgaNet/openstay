# 151. Hotels are sold through the channel manager they already use, by a Distribution context

Date: 2026-12-12. **Accepted**, by the maintainer, in the event-storming session of 12 December 2026. Builds on ADR 109 (a unit is an
ordinary listing; Hotels builds on the model made for one home) and on the hotels storm (a night of a type is never a counter).

## Context

A hotel does not keep its rooms in OpenStay: it keeps them in its property management system (PMS), and most hotels link that
system to the sites that sell their rooms through a channel manager, which sends each site, for each room type and night, the rooms
free, the price and the restrictions, and hands each reservation the site makes back to the PMS. A calendar per room (iCal), which
OpenStay already reads, is rare among hotels. To reach hotels where they already work, OpenStay is to be one more channel a hotel
plugs into its channel manager: Channex first, whose API is open to new channels; SiteMinder, D-EDGE or Mews ask a certified
partnership and come later, behind the same port.

The channel manager speaks its own language — properties, room types and rate plans by its ids, ARI (availability, rates,
inventory), restrictions, reservations — which is not Hotels' (an establishment, its room types, their units, each a listing).

## Decision

- **A new bounded context, Distribution**, in a new supporting subdomain, translates between the two and keeps the connection: an
  establishment linked to its property in the channel manager, the mapping of each room type to the channel manager's room type and
  to the one rate followed (the public one), and the log of what was received and told. It decides no night, no price and no booking.
- **What is received goes through Hotels.** Distribution says, by room type and night, the rooms free, the rate and the restrictions;
  Hotels decides which units to close or open (as BlockUnits chooses units), sets the units' nightly prices (as SetRoomTypePrice), and
  passes the restrictions on, over the relationships Hotels → Booking and Hotels → Pricing that already exist. A unit's calendar
  stays the one rule of what a night is: never a counter (the hotels storm).
- **Nights closed by the channel manager are kept apart** from the hotel's own blocks, as imported nights are (ADR 94): only the
  channel manager opens what it closed.
- **Restrictions per night live in the listing's calendar**, in Booking, beside the nights; any host may set them on the site, and
  a booking that does not meet them is refused by their names.
- **What is made on OpenStay is told back.** Distribution consumes Booking's published facts of a connected establishment's units and
  tells the channel manager each reservation, change of dates and cancellation, as a reservation of the unit's type, prepaid through
  OpenStay: the traveller pays on OpenStay and the hotel is paid out as today.
- **The access is OpenStay's.** OpenStay's access to the channel manager is configuration, never stored per hotel; a hotel gives its
  property's id and allows OpenStay on the channel manager's side. Updates come in on a webhook route anyone may call, held by the
  channel manager's signature, as the payment provider's are.
- **The relationships** Distribution → Hotels (integration events), Hotels → Distribution (a port Distribution owns: an
  establishment's room types, the type of a unit), Booking → Distribution (integration events) and Accounts → Distribution (a port:
  who may connect and map an establishment) are declared in the context map, `planned` until the code carries them.

## Consequences

- The context exists before its first feature, with an empty module, so that the map can declare its relationships (CTX-MAP-DECLARED).
- The storm `conventions/storms/hotel-distribution.yaml` holds the feature; the Channex specifics (its webhook signature, its
  reservation format, how a hotel allows a channel) are verified against its documentation and a test property before the adapter is
  written; the domain does not depend on them.
- A second channel manager is a second adapter behind the same port, and a mapping of its own words; nothing in Hotels, Booking or
  Pricing changes for it.
