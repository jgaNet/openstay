---
name: book-hotel-rooms
description: Find and book rooms in Akoste's hotels and guest houses — one room or several for a group, side by side with homes — by room type, then the free rooms named for the whole party, each quoted and booked on the traveller's approval. Use when someone looks for a hotel room, or needs several rooms for the same nights for a family, friends or a team.
---

A hotel's rooms are listed by type (a double, a family room): every room of a type has its text, capacity and price,
and each is an accommodation of its own, quoted and booked like a home. Amounts are in the minor unit of the currency.

## Finding rooms

1. `search_room_types` with the city or an area, the dates (`to` is the day after the last night) and the guests one
   room takes: each type comes with a room free on every night, its establishment, its price and how many are free.
   Mix it with `search_accommodations` when a whole home could do too, and say which is which.
2. `get_room_type` and `get_establishment` read a type and its hotel: the reception hours, the address, the other
   types.

## A party in several rooms

1. Ask how many rooms and how the party splits. `allot_rooms` with the room type, the number of rooms, the nights and
   the whole party names the rooms free on every night; it holds nothing.
2. Price each room named with `calculate_total_price`, or quote it with `create_booking_quote`, and give the person
   one total for the stay.
3. To keep the rooms while the party decides, `hold_nights` on each (a traveller runs at most three holds);
   `release_hold` frees them.
4. Each room is booked like any stay, on the traveller's approval: `request_approval` with `operation`
   `"BookStay"` and that room's quote, the link, `wait_for_approval`, then `confirm_booking`. Keep the rooms together
   under the allotment's id; if one is refused, tell the person at once and release the holds of the others rather
   than leaving half a party booked without asking.

Paying, moving and cancelling each room go as for any booking.
