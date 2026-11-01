# 23. Changing several calendars at once: one command, one transaction over the listings named, all or nothing

## Context

Feature 22 (`conventions/storms/bulk-calendar.yaml`) lets a host with many places block the same nights, or set the same
seasonal price for them, in every listing at once. The storm decided the one hot spot: the change is one transaction over
several aggregates, every listing is decided and saved in it, and a booking made at the same moment on the same nights
ends with one of the two. The rule of one aggregate per transaction is broken on purpose; a saga would show a half-blocked
state. Nothing in the storm needed a new context or a new relationship: Booking reads the host's listings through
`ListingTerms` as it did for the block of one listing.

## Decision

- **Two commands, one per context, named for what they change.** `BlockNightsInListings` (Booking, `POST /v1/hosts/me/block`
  with `{ listingIds, from, to }`, 204) and `SetSeasonalPriceInListings` (Listings, `POST /v1/hosts/me/seasonal-prices`
  with `{ listingIds, from, to, nightlyPrice }`, 204). Each is the one-listing command of the context, repeated over the
  listings named, and each has one handler, listed once in its Module.
- **Every listing is decided as the one-listing command decides it, before anything is saved.** The caller is signed in;
  each listing is the caller's (Booking's `requireHostOf`, Listings' `loadListingOf`); the range or the season is valid;
  the calendar takes the block, or the listing takes the season (an archived listing refuses it). A refusal of any listing
  returns its failed Result before the first save, so nothing is written for a refused change.
- **All the calendars or listings are saved in the command's one transaction.** The base handler runs `execute()` in the
  context's unit of work, so the saves commit together or not at all. Each save keeps its version check
  (`UPDATE ... WHERE version = ?`), so a booking that took a night in between refuses the save with a conflict; the base
  handler then re-reads and re-decides the whole change, up to three attempts, and the third conflict is the answer
  (the architecture's optimistic-concurrency rule, CONC-OPTIMISTIC). A block and a booking on the same night therefore
  end with one of the two.
- **A listing named twice is changed once.** The ids are de-duplicated in order; saving the same aggregate twice in one
  transaction would conflict with itself.
- **A change that names no listing is refused** (`NoListingNamed`, 422). "Every listing named changes" is vacuous for
  none, but a request with no listing is a mistake the host should hear about, not a silent no-op.
- **The schemas check shape only.** `listingIds` is an array of strings and the dates and the price are the same types as
  the one-listing command's body; a range that makes no sense, a price that is too low, and a listing that is not the
  caller's are the domain's to refuse with their names.
- **Refusals keep their statuses.** The calendar's mapping answers 403 for a listing that is not the caller's, 404 for one
  that does not exist (or is not seen), 422 for a night already booked, requested or held, and 401 for an anonymous caller.
  The Listings mapping does the same for seasons.

## Why

The rule that one command changes one aggregate exists so that a refusal leaves nothing half done. Here the refusal is
decided before the first write, and the one transaction covers the rest, so the rule is kept where it protects the
host: nothing is changed when any listing is not theirs, does not exist, or cannot take the change. A saga would commit
the listings it could change and compensate the others, which is the half-blocked state the storm refused. The version
check of each calendar is what makes a simultaneous booking lose or win as a single one would, without a lock across
the listings.

## Consequences

- **No context and no relationship is added; the context map does not change.** Booking's calendar is written in its own
  transaction with the nights it takes, as before; Listings' seasons are written in theirs.
- **The public API** gains `POST /v1/hosts/me/block` and `POST /v1/hosts/me/seasonal-prices`, as above.
- **Cost.** A bulk change of `n` listings reads and writes `n` aggregates in one transaction. A host with many places pays
  for the listings they name, and a conflict re-runs all of them, which is cheap for the pilot's listings.
- **Not proven by a race test.** The concurrent booking and block are held by the version check and the retry, which are
  tested where they are written (the calendar's and the listing's repositories); the feature's tests cover the refusals
  and the all-or-nothing outcome one request at a time.

## When to revisit

When a host names so many listings that one transaction over all of them is a cost, the change is worth splitting into
batches with their own outcome. When the product wants a partial change (the listings that can take it do), that is a
new storm, and the all-or-nothing rule above changes with it.
