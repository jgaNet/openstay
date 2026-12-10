# 109. Hotels are a new context built on the listing made for one home: a unit is an ordinary listing, a room type is what is searched, and Hotels allots a free unit to the dates

Date: 2026-11-30. **Implemented**; proposed for the maintainer, who decided the direction the same day: an extension of what exists, with the model
made for one home untouched. Depends on ADR 26 (organisations), ADR 80 (trader information), ADR 23 (a hold takes its nights). The
storm that gives Hotels its first commands follows this record; this record is the architecture change it needs (ADR 9 of the
clean-ddd reference: a new context and its relationships are declared before any storm names them, CTX-MAP-DECLARED).

## Context

OpenStay's model sells one home: a listing has one calendar, and a night taken is refused the second time (`NightsAlreadyBooked`, ADR 5,
ADR 7). A hotel sells rooms by the kind — "double room, sea view", twelve of them — and a night is free while a room of that kind is.
Two ways were weighed. Counting units on the listing and in the calendar is the shorter path, but it changes the calendar, the most
sensitive rule of the domain, for every listing. Making each physical room an ordinary listing, hidden from the search on its own, and
putting above it a room type that a traveller searches and that names a free unit when a stay is asked for, changes nothing of what
exists: the calendar, the price, the payment, the review of a room are a listing's. The maintainer chose the second: an extension,
never a change of the model made for one home.

## Decision

- **Hotels is a new bounded context, in the supporting subdomain Hospitality.** It owns the `Establishment` (a hotel, a guest house,
  of an organisation: address, reception hours, what every room shares; draft, published, suspended, archived) and its `RoomType`s
  (name, description, photos, capacity, what is included, and the units). Its language is the map's: establishment, room type, unit,
  allotment.
- **A unit is an ordinary listing, kept out of the search on its own.** A unit keeps everything a listing keeps — its calendar decides
  whether a night is free, its price, its booking, its payment, its review are the listing's — and Hotels keeps only its id under the
  type. A listing attached as a unit is no longer searched on its own; detached, it is again. That is the one touch on Listings: an
  anti-corruption handler on `UnitAttached` / `UnitDetached` that keeps the listing out of the search, or back in, and nothing else;
  every listing that exists today is searched as it is.
- **The room type is what a traveller searches and reads.** Hotels answers a search of room types by city and dates: a type is shown
  while one of its units is free on every night asked for. The site and the assistants mix the two searches in one list, each card
  saying whether it is a whole home or a room of an establishment.
- **Hotels allots a unit; Booking holds it.** When a traveller asks for a stay on a type, Hotels names the first unit free on every
  night (`Allotment`), read from the units' calendars through a port it owns over Booking's read model; the quote is then asked of
  Booking on that unit, as on any listing, and holds it thirty minutes (ADR 23). Two travellers on the last unit: the first quote
  holds it, the second is refused by name — no overbooking, as "never the same night twice" says. The booking, the payment and the
  review that follow are the unit listing's, unchanged.
- **Who may is an organisation with trader information declared.** An establishment belongs to an organisation (ADR 26) that declared
  its trader information (ADR 80); its owners and managers create and change it and its types, its viewers read, through a port Hotels
  owns over Accounts' read model, as Messaging and Pricing do.
- **Six relationships, declared before the storm, planned until the code carries them:** Accounts → Hotels and Listings → Hotels and
  Booking → Hotels, each an owned port of Hotels answered over the other's read model (`EstablishmentActors`, `UnitListings`,
  `UnitNights`); Hotels → Listings, an integration event (`UnitAttached`, `UnitDetached`) read by Listings through an anti-corruption
  handler. Two more, added by the storm's session the same day: Hotels → Pricing and Hotels → Booking, integration events
  (`RoomTypePriceSet`, `UnitsBlocked`) read through anti-corruption handlers, so that a type's price reaches each unit's prices and a
  block of a few units reaches their calendars, each in the words and under the rule of the context that keeps them.
- **The composition root registers an empty module** until the storm gives Hotels its first commands and queries, so that the context
  exists in the tree the conventions check holds to the map.

## Consequences

- Nothing of the model made for one home changes: no new field on the calendar, no new rule in Booking, Pricing or Payments; a listing
  gains one state, "not searched on its own", that no existing listing has.
- A hotel of forty rooms has forty listings, made in a batch by the type; it is the cost of keeping the calendar one thing. The host
  side of the site and the assistants' tools make that batch one gesture.
- What the storm decides next, and this record does not: how a type's units are made (one listing drafted per unit from the type's
  text, or listings the host already has, attached), how a unit's price follows the type's, what a block of a few units is, a booking of
  several rooms at once, and the searches' order when homes and rooms mix.
- Later, as contexts of their own if they come: rate plans (breakfast included, non-refundable), the distribution channels (a channel
  manager), invoices in the establishment's name.

## When to revisit

- If the forty-listings cost shows in the host's screens or in the search's time: a counted inventory on the calendar becomes the
  alternative again, and this record is superseded.
- When a room type needs a price the unit listing cannot carry (a plan, a rate by occupancy): that is Pricing's decision, not Hotels'.
