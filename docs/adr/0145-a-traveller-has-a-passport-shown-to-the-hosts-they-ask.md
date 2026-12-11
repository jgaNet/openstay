# 145. A traveller has a passport, shown to the hosts they ask to stay with and to nobody else, and it keeps no identity document

Date: 2026-12-10. **Accepted**; decided with the maintainer in the storm of the same day
(`conventions/storms/traveller-passport.yaml`), and carried by its first version the same day (see *What the first
version settled*). Depends on ADR 52 (closing an account), ADR 67 (upholding a report) and
ADR 106 (a sensitive document is kept no longer than the decision it serves).

## Context

The maintainer asked for a personal space for travellers, customisable, "the equivalent of a passport". OpenStay knows
a traveller only as an account (an email, a password, a second factor, a language, roles): a host who receives a
request knows the traveller's reviews by other hosts (`GetGuestReviews`, open to any signed-in account) and nothing
else, and the traveller has no place that is theirs beyond the settings of their account.

The word *passport* had two readings. The session settled it: an **image** — the traveller's travel identity on
OpenStay, which fills with a stamp at every stay — and not a place to keep a copy of an identity document. ADR 106
already says why OpenStay keeps no identity document longer than a decision needs it, and a passport needs none.

The passport serves two people. The host who receives a request wants to know who is asking; the traveller wants a
place of their own (their trips, their stamps, what they usually travel with). What one sees must not be what the other
keeps.

## Decision

- **The passport is an aggregate of Accounts, `TravellerPassport`, one per account, beside `Account`.** The account is
  how a person proves themself; the passport is how they present themself. It is opened by the traveller's first change
  (`PassportOpened`); an account without one reads an empty passport.
- **It has two faces.** The *presented* face — the first name and the initial of the last name, a photo, a presentation,
  the languages spoken, a city, the date the traveller joined, the visas and the stamps — and the private *carnet* — the
  trips and the favourites (read where Booking and Listings keep them), the stamps, and the travel preferences.
- **A host sees it from the request on, and only then.** A host, or a member of the listing's organisation, who has a
  request, a quote awaiting acceptance or a booking of the traveller on one of their listings reads the presented face
  (`GetTravellerPassport`); anyone else is refused (`PassportNotShared`, 403). Accounts asks Booking through a port it
  owns (`TravellerStays`), over the existing relationship Booking → Accounts. An administrator may read it too, to
  moderate its photo. The passport has no public page and is
  never indexed.
- **Minimal by default, element by element.** The first name and initial, the visas and the reviews by hosts are always
  shown to such a host. The photo, the presentation, the languages, the city, the date joined and the stamps are each
  shown only once the traveller chooses to show them (`SetPassportVisibility`). The travel preferences are never shown.
- **What is derived is never declared.** A visa is a check the account passed (an email verified, two-factor sign-in
  on). A stamp is one completed stay (checked out, not cancelled), with the city, the country and the month, read from
  Booking through `TravellerStays` when the passport is read. The reviews are read from Reviews where the passport is
  shown, by the site and the assistants; Accounts keeps no copy of any of them.
- **The photo is a file of Accounts, and can be reported.** Sent as a file, normalised as a listing photo is (one size,
  one format, its metadata removed), kept behind a port Accounts owns (`PassportPhotoFiles`), replaced by the next one,
  removed by the traveller at any time. A host who can see it may report it (`ReportPassportPhoto`); Accounts tells
  Moderation by an integration event (`PassportPhotoReported`, a new contract of the existing relationship Accounts →
  Moderation), and Moderation decides it as any report (ADR 67). An upheld report removes the photo and nothing else:
  **a new relationship, Moderation → Accounts**, published language over `ReportUpheld`, whose subject kinds gain
  `passport-photo`; it is declared in the context map, planned, with this record.
- **The travel preferences prefill, and decide nothing.** The usual adults and children, a pet, the settings looked
  for (names of the shared list, asked of Listings through `ListingSettingNames`, over the existing relationship
  Listings → Accounts) and a display currency. The site and the assistants read them to prefill a search and a booking;
  Booking and Listings do not change.
- **Closing the account erases the passport and its photo** (`PassportErased`), as ADR 52 erases the email; the export
  of the account's data carries the passport and the preferences.

## Consequences

- The host decides a request knowing a little more of who asks, and the traveller decides how much. A photo shown at
  the request is a risk of discrimination the maintainer accepted with the report; it is hidden until the traveller
  shows it.
- The passport adds no copy of a stay, a review or a favourite: what it shows changes when they change.
- Moderation gains a fourth kind of subject, and Accounts its first reaction to a decision of Moderation.
- The surfaces follow: a page `/passport/` on the site, a view of the passport in the assistants (`show_my_passport`)
  and a tool for the host's side, linked from the host's booking views; Booking's own reads are unchanged.

## What the first version settled

Writing the first version answered questions the storm had left to it; the storm file says the same.

- **One port to Booking, `TravellerStays`.** Who may read a passport and which stays stamp it are two readings of the
  same list — the traveller's bookings, each with its listing, its host, its status and its dates — so Accounts asks
  Booking for that list once, instead of the two ports (`TravellerHosts`, `TravellerBookings`) the storm named. A host
  reads the passport while a booking of theirs is requested or confirmed; a member of the organisation that holds the
  listing reads it on the same terms.
- **The place of a stamp is Listings'.** The city and the country of a stay are asked of Listings through
  `ListingPlaces`, beside `ListingSettingNames`, over the relationship Listings → Accounts.
- **"Traveller since" is the month of the first completed stay**, not the date the account was opened: it says what
  OpenStay knows of the traveller's travels, and it is derived as the stamps are.
- **The photo is private and read at its own address**, `GET /accounts/passport-photos/{param}` (`GetPassportPhoto`), by
  whoever may read the passport, and by a host only while the traveller shows it. Its bytes are kept by Accounts in its
  own store, never on a public address; the assistants receive it inlined in the passport's answer.
- **The display currency is refused by the shared kernel's rule**, `InvalidCurrency`, as every other currency is.
- **The host's name on the card is the first name and the initial of the last name** (`Camille M.`); a passport with no
  name says none.

## The welcome stamp (2026-12-11)

Decided with the maintainer on 2026-12-11, after the first version.

- **A passport receives its welcome stamp the day its email is verified**, dated that day, as a real stamp is: the first
  `VerifyEmail` that succeeds stamps it, and for an account whose email was verified before the stamp existed (and whose
  day of verification nothing kept), the day of the first start after it (`WelcomeAccounts`, run by the composition root
  as `MarkDemoAccounts` is), never a day guessed from another trace. An account whose email is not verified has no stamp
  yet. The account keeps the day (`AccountWelcomed`); stamping it again changes nothing.
- **The stamp sends a welcome email** that explains simply how OpenStay works (no commission, searching, quoting and
  booking, hosting, the assistants that act only on the person's approval). Accounts publishes `AccountWelcomed` as an
  integration event, Notifications owes the notice once by the event's id, in the account's language, as it does the
  other account notices (the Accounts → Notifications relationship already carries them). The welcome is no preference:
  it is sent once, as the email verification code is.
- **The email shows the stamp as the passport draws it**: the server runs the passport's own drawing
  (`site/ink-stamp.js`, where there is no page), draws it as a PNG with resvg — which follows the words along their arcs,
  as librsvg does not — in Inter and DejaVu Sans (the image installs both), and carries it inside the email (`cid:`), since
  most mailboxes show no SVG and block the images an email fetches. Where it cannot be drawn (no type), the email draws the
  stamp in HTML, with borders and text alone, and the text says it in a line.
- **Every host who may read the passport sees it**, as the first name and the visas: it tells a host how new the account
  may be, and reassures them. It is no stay: its shape and its ink are its own, it is the oldest and so the last, and
  "traveller since" stays the month of the first completed stay.
