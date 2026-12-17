# 170. Tickets are a context apart from Booking, and take no commission

## Context

Booking an activity or an event is a different rule from booking nights: a capacity per occurrence or per ticket category,
short holds, waiting lists, nominative tickets, re-entry. Booking is the core context and the densest; Payments supposes today
that what is paid is a stay (`Payment` carries a booking, a host and a first night).

## Decision

- **Tickets** owns `SlotInventory` (the capacity of one occurrence or one category on it: sold, held, waiting) and
  `TicketOrder` (the tickets of one order, nominative, and its state). No overbooking: one inventory is one aggregate under
  optimistic concurrency (CONC-OPTIMISTIC). A hold expires by the one clock.
- **A successful payment is not a confirmed order**: the order is confirmed only if its hold is still valid; otherwise it is
  refused and the payment refunded, a compensation recorded as a fact.
- **Free tickets need no payment**; paid tickets are paid through Payments, which stays the only context that talks to the
  provider. How Payments pays an order that is not a stay is decided in the storm of milestone 6, without changing how stays
  are paid.
- **Akoste takes no commission on tickets.** A quote names the organiser's price and, apart, the provider's fees passed on,
  as for stays.
- A confirmed or cancelled order is announced as an integration event, for Access (rights) and Trips (the schedule).

## Consequences

- Booking's rules and tests are untouched by tickets.
- The legal responsibilities of ticketing and of regulated activities are checked before milestone 6 ships.
