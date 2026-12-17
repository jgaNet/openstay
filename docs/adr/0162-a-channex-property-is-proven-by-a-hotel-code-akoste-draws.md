# 162. A Channex property is proven by a hotel code Akoste draws

Date: 2026-12-16. **Accepted**, by the maintainer, as part of the fixes of the security audit of December 2026. Amends ADR 151 (hotels
are sold through their channel manager) and ADR 156 (one live connection per property).

## Context

A host connected an establishment to a Channex property by typing its id, and nothing proved the property was theirs (audit finding
M11). The id they typed was the `hotel_code` Channex sends with each update and Akoste sends back with each booking: whoever named
another hotel's code first received that hotel's rates and availability on their own establishment's activity, and had their own
bookings told into that hotel's inventory; ADR 156's unique index on the property only turned the race into a squat that kept the real
owner out. The webhook is held by one key, the same for every property (Channex's Open Channel signs no body).

What Channex's documentation says (read on 16 December 2026):

- [Open Channel API](https://docs.channex.io/for-ota/open-channel-api): when a hotel adds the channel to its property in Channex it
  enters the connection settings — the endpoint, an **API Key** ("Your API key to identify Channex api push. By default we will send
  this API Key as a header `api-key`. Can be empty.") and a **Hotel Code** ("Your hotel code to identify which property on your side.
  This will be your property ID."). Channex calls `GET …/test_connection/?hotel_code=…` and `GET …/mapping_details/?hotel_code=…`
  with it, and every `POST …/changes/` carries `hotel_code` in its attributes; a booking pushed back to Channex names it, and "Unknown
  codes are rejected with `404 not_found`". No body is signed.
- [Channel API examples, e.g. BookDirectOpen](https://docs.channex.io/channel-api-examples/book-direct-open): for a certified channel
  built on the Open Channel API, "the only setting to collect from the user is `hotel_code` — the code of the hotel on the
  [channel] side"; Channex's test connection "forwards the hotel code to [the channel] and relays the answer", and `success: true`
  "means [the channel] recognises the hotel code and the hotel is ready for connection on [its] side". Such a connection "maps exactly
  one Channex property to one [channel] hotel".

So the API key is the channel's (and, once certified, set by Channex for the channel, not per property), while the hotel code is the
one value a hotel enters per property, and Channex sends it with every request about that property: the channel decides what it is.

## Decision

- **Akoste draws the hotel code.** Connecting an establishment draws a code at random (40 lowercase hexadecimal digits, 160 bits,
  `IHotelCodes`, as the calendar links' secrets) and answers it, with the time it must be sent by, to the host who connected
  (`{ id, hotelCode, hotelCodeExpiresAt }`, an operation's result being read by its author only). The host enters it as the Hotel Code
  of Akoste's channel in Channex, for their property. The property id the host types stays, as their own reference, and proves and
  reserves nothing.
- **A connection is pending until Channex sends its code.** The first update carrying it, held by the webhook key, connects it
  (`ConnectionProven`) and is applied; only someone who can add a channel to the property in Channex, and was given the code, can make
  Channex send it. Until then nothing is applied (no update can even reach it), no booking is told (noted `notProven` on the activity),
  and it is neither paused nor resumed (`ConnectionPending`); it may be mapped and disconnected.
- **A code proves nothing after 48 hours** by Akoste's one clock: an update carrying it then is noted `codeExpired` and applied to
  nothing. Connecting a pending (or disconnected) establishment again draws a new code; the old one proves nothing any more.
- **Updates and bookings go by the hotel code.** The repository finds a connection by it (`findByHotelCode`); a partial unique index
  holds one connection not disconnected per (channel, hotel code), replacing ADR 156's index on the property id, and
  `PropertyAlreadyConnected` is gone: naming another's property takes nothing from it, so there is nothing to race for.
- **The code is a secret of the owner and the managers.** `GetChannelConnection` and `get_channel_connection` answer it to them, null
  to a viewer, with `hotelCodeExpiresAt` and `hotelCodeExpired` (said with the clock) while pending; it is in no event and no log line.
  The hotels page shows it, in French and English, with where to enter it and until when.

## Consequences

- One domain event (`ConnectionProven`), one named refusal (`ConnectionPending`), two activity reasons (`notProven`, `codeExpired`), a
  status (`pending`) and three fields on the connection's read model, all additions; `PropertyAlreadyConnected` is no longer returned.
- A row kept before this decision takes its property id as its hotel code and keeps its status: it was the code its host entered in
  Channex, and it is not proven. Akoste is in pre-launch; any such connection is to be disconnected and connected again, so that its
  host enters a drawn code in Channex.
- To be confirmed with Channex before production: that the Hotel Code a hotel enters for a certified Akoste channel is free text Akoste
  may choose (the docs say so of the Open Channel and the Open Channel–based channels); that one hotel code is mapped by one property
  only (a code entered in two properties would bind both); and whether Channex can send a per-property API key, which would hold each
  request by its property's own key rather than by one key and a code. Akoste does not serve the `test_connection/` and
  `mapping_details/` endpoints Channex calls when a hotel adds the channel (its webhook is one route, ADR 151's open hot spot):
  serving `test_connection/` to answer `success` only for a code Akoste drew would let a hotel see at once that it typed the code right.
- Whoever learns a code before it is proven, and can add a channel to a Channex property, could bind that property to the host's
  establishment: the code is shown to the owner and managers only, expires in 48 hours, and only room types the host mapped, by Channex's
  own ids, are ever applied.
