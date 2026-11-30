# 108. The photos of a listing are kept in a bucket in Europe and read under a stable public address: two ways in, one behaviour, a reaction that removes, and a refusal by name without a bucket

## Context

The session of 30 November 2026 (`conventions/storms/listing-photos.yaml`): a host adds photos to a listing, orders them — the first is
the cover — and removes them; the site, the search, the listing's page and the assistants' tools read each under an address that does not
change. OpenStay had kept files before (the attachments, the transfer proof of ADR 76, the verification documents of ADR 106), every one
of them in its own table and read back through OpenStay. A photo is different: it is read by anyone, often, from a page or a card, and
OpenStay has no reason to be in the way of every read. And the first way a host adds one is their assistant (ADR 99, ADR 101), which
holds an address more easily than ten megabytes.

## Decision

- **The photos are kept in a bucket of Google Cloud Storage in Europe** (`europe-west9` or `europe-west1`), paid by the gigabyte — cents
  a month at launch — rather than in the free tier, which is offered in the United States only: the data of French homes stays in the
  European Union. The bucket serves its objects publicly and lists nothing; an object's name carries an unguessable id
  (`listings/<listing>/<uuid>`), so an address is read by whoever holds it and found by nobody else. No resizing yet: the address serves
  the bytes as sent.
- **The bucket is an outside system behind a port of Listings named for what it does**, `IListingPhotoFiles` — keep a photo's bytes under
  a key and say their public address, remove them — and nothing in the domain knows Google. The adapter,
  `GoogleCloudStoragePhotoFiles`, speaks the bucket's JSON API with plain HTTPS and a service-account token it signs with `jose`, a
  library the binding already allows adapters: no library is added and the architecture is unchanged. The bucket's name, the service
  account and an optional public address come from the composition root's configuration (`GCS_PHOTOS_BUCKET`,
  `GCS_SERVICE_ACCOUNT_EMAIL`, `GCS_SERVICE_ACCOUNT_KEY`, `GCS_PHOTOS_PUBLIC_URL`), never from the tree. Should the JSON API prove
  brittle, adding the official client is an architecture decision of its own.
- **Two ways in, one behaviour of the listing.** `AddListingPhotoFromUrl` is the assistant's way: it takes the public https address of
  an image, and OpenStay fetches it through a second port named for what it decides, `IPhotoFetcher` (what an address holds), whose
  adapter guards the fetch — https only; a public host, the name resolved before connecting and a redirect re-checked, so that no
  private, loopback, link-local or metadata address is ever reached; a deadline of five seconds; ten megabytes at most, the body stopped
  past it. An address OpenStay may not fetch is `PhotoUrlNotAllowed`; one it cannot reach, or that gives no image within the limits, is
  `PhotoUnreachable`. `AddListingPhoto` is the site's way, and the assistant's for an image small enough to carry: the bytes themselves,
  as a verification document is sent, under the same body limit. Both end in `Listing.addPhoto`, which checks who acts (the host or a
  manager of its organisation, as for every change of a listing), refuses an archived listing and the twenty-first photo
  (`TooManyPhotos`), and records `ListingPhotoAdded`.
- **A photo is what its bytes say.** `ListingPhotoFile`, the shape ADR 106 gave the verification documents: a JPEG, a PNG or a WebP read
  from the first bytes, never from the name or from what a sender says — a HEIC, a PDF or anything else is `UnsupportedPhotoType`
  (converting a HEIC would need an image library, decided later) — 1 byte to 10 MB (`InvalidPhotoSize`), a name of 1 to 200 characters.
- **The bytes go to the store inside the command's transaction, before the fact is saved.** A store that refuses records nothing. A
  listing that refuses once the bytes are in — the host's refusal, an archived listing, the twenty-first photo — has the object removed
  again before the refusal is answered, so that nothing of a refused add stays in the bucket; with the local stand-in the transaction's
  rollback does the same.
- **The order is the host's.** `ReorderListingPhotos` takes every photo's id once and no other (`InvalidPhotoOrder`) and records
  `ListingPhotosReordered`; the first is the cover. `RemoveListingPhoto` records `ListingPhotoRemoved` with the object's key
  (`PhotoNotFound` otherwise). Each answers the photos left, in order, as the operation's result; an add answers the photo as it is kept.
- **The object is removed after the fact is durable.** A reaction of Listings, `ListingPhotoRemovedHandler`, removes the object once
  `ListingPhotoRemoved` is published from the outbox, at least once as every reaction (ADR 11); an object already gone is no failure, and
  a store that refuses fails the reaction, which is recorded and waits. Only an explicit removal removes: a listing archived or an account
  closed keeps its objects, and what becomes of them is a later storm.
- **Read under the address, everywhere, unchanged.** The listing keeps each photo's id, key, public address, type, size and time; its read
  model carries `photos`, in order, the cover first — on `GET /listings/{id}`, `GET /listings/mine`, the search through Booking's port
  `IListingTerms`, and the assistants' tools. The bytes are never in a read model.
- **Without a bucket, an add is refused by name.** `PhotosNotConfigured`, as a payment is refused when no provider is configured (ADR 29):
  a server that lacks an outside system refuses, never 5xx. Reading, ordering and removing need no bucket beyond the removal's reaction,
  which waits. For the suites and a developer without a bucket, `PHOTOS_LOCAL=true` wires a stand-in that keeps the bytes in the database
  and serves them from the server's own address (`GET /v1/photos/{key}`, a route of the composition root, not of Listings).
- **Exposed to assistants at L2.** `add_listing_photo` (from an address), `reorder_listing_photos` and `remove_listing_photo`, with the
  scope `accommodation:write`, for a signed-in host, not idempotent since no command takes an idempotency key; usable from the remote
  transport once phase 2 (ADR 103 to 105) serves it, refused by the anonymous STDIO transport as every command of a signed-in account.

## Consequences

- No new context and no new relationship: the search reads the photos through the port Booking already owns over Listings' read model
  (ADR 4), and the integration events are unchanged.
- An address, once answered, is stable: a photo removed answers 404 at its address; one replaced is a new photo with a new address.
- The guards of the fetcher are OpenStay's, not the assistant's: an assistant that gives an address inside a private network learns it by
  name and never reaches it. The host name is resolved before the connection and again at every redirect; the connection itself resolves
  it once more, so a name that answers differently within the same few seconds is the one gap, accepted for a deadline this short.
- The unit tests speak to a fake network, never to Google; the end-to-end suite runs on the stand-in and a fake network behind the real
  guards. A bucket is needed only in production, and its credentials are the composition root's.
