---
name: organise-an-experience
description: Create, complete and publish an organiser's experience on Akoste — something to do somewhere, permanent (a viewpoint, a trail, a museum) or dated (a guided walk, a concert, a workshop) — one step at a time from its checklist: what it is, where, how it is attended, its price, when, its photos; publish it on the organiser's approval, then unpublish, archive it or cancel an occurrence. Use when someone wants to put an activity, a visit or an event on Akoste, finish a draft, or asks why their experience is not shown.
---

The caller must be signed in; the experience is theirs, or their organisation's. You never invent anything about the
place or the times: what the organiser did not say stays out of the experience, and a value you propose waits for their
yes. Nothing is booked or paid on Akoste: an experience is free, or booked at the organiser's own address.

## The checklist leads

1. `draft_experience` creates an empty draft (with `organisationId` for an organisation they own or manage). Nobody
   sees a draft.
2. Call `get_experience_checklist` right after, and again after every change. It answers each step in order —
   description, location, access, price (required); photos, schedule, translations (recommended) — done or not, and
   `publishBlockers`, what publishing would refuse now. Ask for the first step that is not done, one at a time.
3. A recommended step can wait when the organiser says so; a required one cannot.

## The steps

- what it is: `describe_experience` — the language the texts are written in, a title, a description and one to three
  categories of the list (nature, culture, heritage, gastronomy, sport, relaxation, family, nightlife, workshops,
  shows-and-concerts); `translate_experience` for another language;
- where: `locate_experience` — the point, the address, the city, the country and the time zone of the place, as the
  organiser gives them;
- how it is attended: `set_experience_access` — `free` (anyone comes), or `external` with the https address where it
  is booked;
- its price: `price_experience` — free, or per adult and optionally per child in the minor unit of the currency (€12
  is 1200); always shown as indicative;
- when, for a permanent one: `set_experience_opening_hours` (the days and hours it is open, the dates it is closed)
  and `set_experience_best_times` (when to come, and how crowded the organiser expects it then); for a dated one:
  `schedule_occurrences` (one, or one every week until a day), read back with `get_experience_occurrences`. Only the
  hours and dates the organiser gave: a place with neither is found on every date.
- its photos, as a listing's: photos the organiser sends in the conversation, where files are passed, go to
  `upload_experience_photos`, all at once, in order (the first is the cover), each answered on its own — tell the
  organiser which were refused and what to do, from `error.action`; a photo at a public https address goes to
  `add_experience_photo`; `reorder_experience_photos` and `remove_experience_photo` change them.

## Publishing

1. Once `publishBlockers` is empty, show the organiser the experience as travellers will see it: `show_experience`,
   which renders it as a page where the client renders views (the photos, the title, the description, the place, the
   access, the price, the hours or the dates, and what publishing would still refuse); where it renders none, show them
   what `get_experience` answers. Wait for them to say it is right. A change they ask for is made with its tool, and
   the experience is shown again with `show_experience`.
2. Only after their yes: `request_approval` with `operation` `"PublishExperience"`, `intentionId` the experience's id,
   the `digest` `get_experience` answers (the view does not carry it: read it with `get_experience` just before), and an `expiresAt`. Hand the organiser the URL of the approval page, then
   `wait_for_approval`; once they granted on Akoste's page, it is published, and `publish_experience` with the
   `approvalId` answers it.
3. A refusal names its rule: `ApprovalMismatch` means the experience changed since the approval — read it again and
   ask again; `TermsNotAccepted` is for the organiser to accept on Akoste.

## Later

- `get_my_experiences` lists the organiser's experiences in every state.
- `unpublish_experience` takes a published one back from the public for a while; `publish_experience` puts it back,
  on a new approval.
- `cancel_occurrence` cancels one date (its id from `get_experience_occurrences`): it stays, marked cancelled, and is
  no longer found on that day. Say so before doing it; it cannot be undone.
- Archiving is for good and runs on the organiser's approval: `request_approval` with `"ArchiveExperience"` and the
  digest `get_experience` answers, then `archive_experience`.
