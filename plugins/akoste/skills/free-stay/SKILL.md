---
name: free-stay
description: Find and ask for a free stay on Akoste with a host who hosts for nothing — a few nights, always on request, with the traveller's own introduction and a well-filled passport, and a verified card when the host asks for one. Use when someone looks for free hosting, couch surfing or a place to stay without paying.
---

Some hosts host for free: nothing is paid, a stay is a few nights at most (the host says how many, 14 at most), and
every stay is a request the host accepts or declines after reading the traveller's introduction and passport.

## Finding one

`search_accommodations` with `free` true (and the city or area, the dates, the guests); `show_search_results` shows
the same as cards. A listing's page (`get_accommodation_details`) says the longest stay it takes and whether its host
asks for a verified card.

## Before asking

1. The passport is what the host reads: `get_my_passport`. Suggest showing the presentation, the languages and the
   stamps (`set_passport_visibility`) and completing them (`describe_passport`) — with the traveller's own words,
   never yours.
2. A host who asks for a verified card: `verify_card` gives the page where the traveller verifies it (never charged);
   `get_card_check` says when it is done.

## Asking

1. The introduction is the traveller's: ask them who they are, why they travel and why this place, and help with the
   words if they wish; read it back and use it only once they agree. Never write one in their name.
2. `create_booking_quote` for the nights and the guests; the total is zero.
3. `request_approval` with `operation` `"BookStay"`, `intentionId` the quote's id, its `digest`, `expiresAt` its
   `validUntil`, and `arguments` carrying `introduction`. Without it the request is refused (`IntroductionMissing`).
   Hand the person the link, then `wait_for_approval`; `confirm_booking` with the `approvalId` reads the request.
4. The host answers; a question before asking is a message (see the skill to talk to the host).
