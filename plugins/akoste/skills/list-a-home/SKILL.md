---
name: list-a-home
description: Create, complete and publish a host's listing on Akoste, one question at a time from the listing's checklist — the place, the layout, the amenities, the price, the rules, the texts, the photos, the registration, the arrival — from what the host says or from the text of a listing they already have elsewhere, then publish it on the host's approval. Use when someone wants to list a home, a room or a venue, finish a draft, or asks why their listing is not published.
---

The caller must be signed in; the listing is theirs, or their organisation's. You never invent anything about the home:
what the host did not say stays out of the listing, and a value you propose waits for the host's yes.

## The checklist leads

1. Call `get_listing_checklist` as soon as the host wants to list a place, without a listingId before the draft exists,
   and again after every change. It answers each step (location, layout, amenities, pricing, rules, texts, photos,
   registration, arrival, review) with its state, what publishing would refuse now (`publishBlockers`), and `next`:
   the one question to ask now, with its options and sometimes a suggested value.
2. Ask `next`'s question as it is given, one at a time, with its options. Send the tools only values taken from
   `options[].value`, never a guessed one. Present a suggested value as a proposal, with its reason, and wait for the
   host to agree or change it.
3. A step that is not required can wait when the host says so: pass it in `skip` on the next call.
4. Amounts are in the minor unit of the currency: €85 a night is `nightlyPrice` 8500.

## From the first answers to a draft

`draft_listing` creates the draft from the title, the city, the capacity, the nightly price, the cleaning fee and the
cancellation policy (flexible, moderate or strict); the country, the currency, the language of the texts and the
rooms are optional. A draft is not bookable and nobody sees it. Then follow the checklist; the tool of each step is in
its answer. The usual ones:

- the place: `locate_listing` (the address as the host writes it, or coordinates), `set_listing_country`,
  `set_listing_time_zone`, `declare_settings` (seaside, mountains, city, its view, what is nearby, the kind of place;
  `get_listing_settings` lists them, and `propose_setting` proposes one the list lacks, in the host's words);
- the layout and the texts: `describe_listing` (title, description, capacity, rooms, prices, policy),
  `set_listing_default_language`, `translate_listing` for another language
  (`get_listing_translations` reads them);
- the amenities and the rules: `declare_amenities`, `declare_house_rules` (pets, smoking, events, arrival and
  departure times), `set_arrival_days`, `set_stay_limits`;
- the price: `set_extra_guest_fee`, `set_nightly_prices` for given nights, `set_listing_currency`;
- how it is booked: `set_booking_mode` (instant, or on request), `set_listing_visibility` (listed, or unlisted for a
  host who shares the link only);
- what the city asks: `set_registration_number`, with the number the host gives;
- the arrival: `set_arrival_instructions`, private, sent to the traveller of a paid booking only.

A place that is not a home has its own tool: `set_event_venue` for a hall or a venue let by the day (the events it takes: `get_event_types`), `set_free_hosting`
for a host who hosts for free.

## A home already listed elsewhere

A host whose home is already let on another site may paste its listing's text, or give its address. Akoste never
fetches such a page: read it yourself where you can open it, otherwise ask the host to paste the text. Take from it
only what the host may reuse — the place, the layout, the amenities, the house rules, the host's own description —
never its reviews, its ratings or its photos. Propose each answer of the checklist from it, one step at a time, for the
host to confirm; what the page does not say is asked, never guessed.

Once the listing is a draft, offer to follow the other site's calendar: `link_outside_calendars` with the iCal address
the host copies from that site, so that a night booked there is blocked here.

## Photos

- Photos the host sends in the conversation, where files are passed: `upload_listing_photos`, all at once, in the
  order given (the first is the cover). Each is answered on its own: tell the host which were refused and what to do,
  from `error.action`.
- A photo at a public https address: `add_listing_photo`.
- A photo on the host's device, behind a private link, or sent where files are not passed: `open_photo_upload_link`,
  and give the host its url (valid thirty minutes) to add photos from their device without signing in. A refusal of
  `add_listing_photo` that carries `uploadPage` is answered with that link, never by trying another address.
- `show_listing_photos` shows them in order; `reorder_listing_photos` and `remove_listing_photo` change them, and
  `manage_listing_photos` lets the host do it in a view.

## Publishing

1. A blocker the host or the site resolves (the terms to accept, a document to send) comes with a link in `links`:
   give it to the host, never look for a way around it.
2. Once `publishBlockers` is empty and `next` is the review step, show the host `preview.summary` as it is, with
   `preview.url` (the page as travellers will see it), and wait for them to say it is right. A change they ask for is
   made with its tool, and the preview is shown again. `show_listing_preview` shows the same in a view.
3. Only after their yes: `request_approval` with `operation` `"PublishListing"`, `intentionId` the listing's id, the
   `digest` the checklist or the listing answers, and an `expiresAt`. Hand the host the URL of the approval page, then
   `wait_for_approval`; once they granted on Akoste's page, call `publish_listing` with the `approvalId`.
4. A refusal names its rule: `ApprovalMismatch` means a term changed since the approval — read again and ask again.

## Later

`get_my_listings` lists the host's listings in every state; `edit_listing` opens one to edit in a view. `suspend_listing` takes a published one off the market for a while (bookings made stand), and `publish_listing` puts it back. Archiving one
is for good and runs on the host's approval: `request_approval` with `"ArchiveListing"`, then `archive_listing`.
