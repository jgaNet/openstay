---
name: hotels-and-channels
description: Run a hotel, a guest house or a host's business on Akoste — the organisation and its members, an establishment with its room types and rooms, its connection to the channel manager it already uses, and the host's own page, their direct channel. Use when someone runs several rooms or listings as a business, opens a hotel, connects a channel manager, or wants a page of their own to send guests to.
---

What an organisation holds is acted on by its owner or a manager; a member who may not is refused by name. Amounts are
in the minor unit of the currency. Read before you change, and say back what you are about to do.

## The organisation

- `get_my_organisations` and `get_organisation`: the organisations, their members and their permission, their
  listings.
- `move_listing_to_organisation` moves one of the host's listings into an organisation they own; its managers then
  act on it.
- `get_trader_information` reads the trader information the business declared, which a hotel needs;
  `declare_trader_information` declares or changes it (legal name, registration number, address, and the consumer mediator
  the business adheres to), and `clear_trader_information` removes it when the host no longer lets as a professional.

## A hotel or a guest house

1. `open_establishment` opens it as a draft: name, description, address, city, country, currency, reception hours,
   the language of its description. `locate_establishment` places it on the map (exactly: a hotel's address is
   public); `translate_establishment` writes its description in another language.
2. `add_room_type` adds a type of room — its name, description, capacity and nightly price — and `add_units` gives
   it 1 to 50 rooms, each an accommodation of its own with the type's text and price. `set_room_type_price` prices
   every room of the type at once; `translate_room_type` translates it; `get_room_type` and `get_establishment` read
   them.
3. `block_units` blocks some rooms of a type for some nights, the first free ones.
4. Travellers find rooms with `search_room_types`; `allot_rooms` names the free rooms of a type for a party, which
   are then quoted and booked as any accommodation.

## The channel manager

An establishment that already uses a channel manager keeps it: Akoste follows it rather than the other way round.

1. `connect_establishment` with the property's id there; then `map_room_types` maps each room type to the channel
   manager's room type and to the one public rate Akoste follows. A type left out is not followed.
2. From then on the rooms free, the rates and the restrictions it sends close, price and restrict the rooms, and each
   booking made on Akoste is told back to it.
3. `get_channel_connection` reads the connection and its mapping; `get_channel_activity` what it received and told,
   with why an update was applied to nothing. `pause_channel_connection` and `resume_channel_connection` stop and
   restart applying what it sends; `disconnect_establishment` ends it and opens again every night it had closed.
4. `get_channel_tourist_taxes` and `set_channel_tourist_tax` say which channels collect the tourist tax for the host.

## The host's own page

A page on Akoste under a name the host chooses, to send their guests to beside the other platforms; bookings made
from it are counted apart (`get_booking_sources`).

- `open_host_page` opens it (3 to 40 lower-case letters, digits and hyphens), for the host or an organisation they
  manage; `get_my_host_pages` lists the pages they may change.
- `pick_host_page_listings` chooses the listings it shows, in order; `get_host_page` reads it as anyone does.
- `rename_host_page` changes its name: the old address stops working at once, so say it before doing it.
