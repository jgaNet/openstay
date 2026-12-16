# 160. The photos and the calendar links kept before ADR 157 are brought to it

Date: 2026-12-16. **Accepted**, as part of the fixes of the security audit of December 2026. Amends ADR 157 (its consequences on
the data kept before it).

## Context

ADR 157 made every listing photo go through `SharpPhotoNormaliser`, which writes it again with no metadata, and made the outside
calendars `https://` only. It changed what comes in, not what was already kept:

- the listing photos the site, the upload link and an address kept before it are in the store as they were sent, at a public
  address, with the phone's EXIF — its GPS position among them — while the map blurs the listing's place by a hundred metres;
- the outside calendars linked as `http://` before it are kept, never fetched, and read as `unreachable` until their host gives
  the `https` address.

The passport photos were written again from the first (ADR 145: every way in goes through `SharpPassportPhotoNormaliser`, which always
decodes and writes a JPEG, with no shortcut that kept the bytes as sent): none is owed anything. The attachments of a conversation and
a transfer proof stay as sent, as ADR 157 decided: they are private to their parties and never published.

## Decision

- **The listing photos kept before ADR 157 are written again by the jobs, a few at a time** (`RewriteListingPhotos`, Listings). The
  application already does the work nobody asks for on its timer (`JOBS_INTERVAL_SECONDS`, ADR 34): the sweeps of the bookings, the
  payouts, the outside calendars. The backfill is one more command among them, sent by nobody: it ends on its own after the deploy,
  with no step for an operator to forget, on every environment the same way, and the Tracker records each run as it records the
  sweeps'. Each run takes ten photos, reads each from the store (`IListingPhotoFiles.read`, added to the bucket and to the local
  stand-in), writes it again through the same normaliser as a photo that comes in now, and puts it back under its own key: the photo
  keeps its address, and the listing answers it at the size of the bytes kept. Reading, decoding and writing happen before the
  transaction, as the sweep of the calendars fetches before its own; the transaction records the outcomes.
- **Which photos are owed is decided once.** `listing_photo_rewrites` is made on the first start after the deploy and filled, in the
  same statement, with the key of every photo the listings hold then; a photo kept since was normalised as it came in and is not in
  it, and a database made after it owes nothing. A photo is owed until its outcome is recorded: `rewritten`, `refused` or `gone` (its
  photo or its object removed before its turn). A recorded photo is never taken again, and a restart resumes where the last run
  stopped. A store that does not answer ends the run and records nothing for the photo it was on: the next run tries it again.
- **A photo the normaliser refuses** (bytes that do not decode, or past the limits; the site and the link did not decode before ADR
  157) is logged, recorded as `refused`, and never tried again. Its bytes are kept as they were: the listing still holds it, and its
  host still sees it and removes it as any photo. The read models stop showing it to anyone else — the listing as anyone reads it,
  the host's page's cover — so that its metadata is no longer published by a page; its object stays at its unguessable address until
  its host removes it.
- **The outside calendars linked as `http://` are followed at their `https://` address**: a statement run on every start, with the
  calendars' tables, rewrites the scheme of every link and of the rows that name it (its events, its imported nights, its conflicts,
  the conflicts announced), so that what was read and announced under the old address stays the same calendar's. The providers hosts
  link (Airbnb, Booking.com, VRBO, Google) serve the same path over https. A listing that already follows the https address keeps the
  http one as it was; the second start changes nothing. A link the https address does not answer stays `unreachable`, as any link that
  does not answer, and its host replaces it.

## Consequences

- After a deploy, the photos kept before ADR 157 lose their metadata at ten a minute (`JOBS_INTERVAL_SECONDS` of 60), on every
  instance that runs the jobs. Two instances may take the same photo in the same minute: it is then compressed once more, from bytes
  with no metadata, and recorded once. A run interrupted between the put and the record does the same.
- A JPEG photo is compressed again at quality 90, as a photo that comes in is. The bucket and the browsers may serve the old bytes
  until their cache expires (an hour by default for a public object of Google Cloud Storage).
- A photo kept by a server of the previous version while the deploy rolls out, after the table was made, is not in the list: the
  window is the length of the rollout.
- The jobs send one more command a tick; once every photo is recorded, it finds none owed and does nothing.
- A host whose outside calendar was `http://` sees it synchronised again from the next sweep, unless its provider does not serve it
  over https.
