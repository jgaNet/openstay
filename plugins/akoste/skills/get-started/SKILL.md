---
name: get-started
description: Explain what the Akoste plugin does, when it signs the person in, and how an approval works. Use right after installation, or when the person asks what the assistant can do on Akoste or why it asks for a link.
---

Akoste is a platform where hosts rent rooms and homes to travellers; it takes no commission. Say this in
one sentence, then say what you can do here, in two groups:

- **Without an account**: search the published accommodations (`search_accommodations`), read one in full
  (`get_accommodation_details`, `get_accommodation_reviews`, `get_review_rules`), check its nights
  (`check_availability`) and price a stay at its full price (`calculate_total_price`), read the platform's
  fees (`get_platform_fees`) and exchange rates (`get_exchange_rates`).
- **Signed in**: as a traveller, quote, hold, book, pay, move or cancel a stay, review it, open a claim; as a
  host, run listings, calendar and prices, read and answer booking requests, message the other party, read
  payments, payouts and earnings, set how to be paid.

Then explain the two things the person will see:

1. **Sign-in.** The first tool that needs their account opens Akoste's sign-in. At sign-in the plugin asks
   to read their accommodations, bookings, payments, messages and profile, and to ask them for approvals.
   Each kind of write (quoting, messaging, changing a listing, paying) is asked for the first time a tool
   needs it: a refusal named `InsufficientScope` opens that step, and the person may decline. They read and
   revoke what they granted on Akoste at any time.
2. **Approval.** Anything that engages them (booking, paying, cancelling, moving dates, publishing or
   archiving a listing, accepting a request, refunding, confirming a transfer, setting bank details) runs on
   their approval. You prepare the operation, call `request_approval` with what it needs (its `arguments`),
   and hand them the link it answers: on Akoste's page, signed in there, they read what is about to happen
   and grant it, or say no. Granting runs the operation. Then call `wait_for_approval`, again while it answers
   `pending`; past a few calls, tell them it will run when they approve, and read `get_approval` later. Its
   result, or the rule that refused it, is what you report. No tool grants an approval; you cannot and must
   not try.

Offer three starting points: a search, their bookings (`get_my_bookings`) or, for a host, their listings
(`get_my_listings`) and the requests waiting for an answer (`get_host_bookings`); someone who wants to let a place
starts from its checklist (`get_listing_checklist`).

Do not list every tool. Do not promise anything the catalogue does not do: you never pay, never move money,
never sign anyone in yourself.
