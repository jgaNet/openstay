# 132. An assistant imports several photos at once, each answered on its own, normalised with sharp, and a retry adds nothing

## Context

ADR 130 let ChatGPT pass one photo at a time to `add_listing_photo` (`openai/fileParams`). On 8 December 2026 the owner asked
for the whole gallery from ChatGPT ("OpenStay — Native ChatGPT Photo Upload"): several files in one call, an answer per file, no
duplicate when an agent calls again after a timeout, twenty photos at most even when two calls race, the files' metadata
removed (a phone's photo carries its GPS position), and the checklist sending the host there first. ADR 108 had kept photos
as they were sent and left an image library to "a decision of its own". The session of the same day
(`conventions/storms/import-listing-photos.yaml`) decided what follows.

## Decision

- **One command, one behaviour.** `ImportListingPhotos` (`POST /listings/{id}/photos/import`, and the tool
  `upload_listing_photos`) takes 1 to 20 files, each a provider's name, its id for the file, a temporary address and an
  optional name. Every file ends in `Listing.addPhoto`, with the checks and the fact (`ListingPhotoAdded`) the site's upload,
  the address and the link already have. There is no second system of photos: the provider is the transport's word. The MCP
  adapter turns OpenAI's file references (`file_id`, `download_url`, `mime_type`, `file_name`) into the command's files under
  the provider `openai`; the domain never sees an OpenAI name.
- **Who acts first.** The listing answers whether the caller may add photos and how many more it takes (`photoRoomFor`)
  before a single file is read: a caller who is not the listing's side or an archived listing is refused whole, and nothing is
  fetched. A listing with no room answers each new file `TooManyPhotos` without reading it.
- **Read as any address.** Each file is read through `IPhotoFetcher`, ADR 108's guarded fetcher, unchanged: https only, a
  public host resolved before connecting and again at every redirect (three at most), no private, loopback, link-local or
  metadata address, a deadline, 10 MB at most with the body stopped past it. No list of OpenAI's hosts is assumed. Four files
  are read at once.
- **What the bytes say, then sharp.** `ListingPhotoFile` reads the type from the first bytes and holds the size, as before.
  A new port, `IPhotoNormaliser`, answered by `SharpPhotoNormaliser` (sharp 0.34, libvips, prebuilt for `node:24-slim`),
  reads the image's size from its header and refuses one past 12,000 pixels a side or 50 million pixels
  (`InvalidPhotoDimensions`, a rule of `ListingPhotoFile`) before decoding; the decoder is bounded the same way
  (`limitInputPixels`). It decodes the image once to prove it is one (`InvalidPhotoContent`), and writes it again only when it
  carries an orientation or metadata: upright, in its own type (JPEG and WebP at quality 90), with no EXIF, GPS, XMP or IPTC.
  Any other image is kept byte for byte.
- **Each file on its own.** The answer lists every file in the order given (`uploaded`, `alreadyImported` with the photo, or
  `rejected` with the rule's name and what the host can do: `retry`, `send_again`, `choose_another_file`, `use_upload_page`,
  `remove_photos`), a summary (requested, uploaded, already imported, rejected, the listing's photos, the room left), the
  listing's photos in order, its status, which the import never changes, and the host's page as the fallback. The valid files
  are added in their order; a bad one stops nothing.
- **A retry adds nothing.** A photo an import adds keeps its source (`<provider>:<file id>`) and the SHA-256 of the bytes kept
  (two nullable columns of `listing_photos`, added in place). A file whose source is already a photo of the listing is
  answered `alreadyImported` before it is read; a file whose normalised bytes are already a photo's is answered the same, under
  any id, and nothing is stored. The temporary address is never the key. A photo removed takes both with it, so the same file
  can be imported again. The tool is published `idempotentHint: true`.
- **Races and orphans.** The listing is the consistency boundary: of two imports at once the second save is a concurrency
  conflict and the import is decided again on fresh state (CONC-OPTIMISTIC). Before it is, every object the losing attempt kept
  is removed; an object the listing refuses is removed at once, as ADR 108 decided. A crash between the bucket and the commit
  can still leave an object no photo names, as for every way in.
- **The temporary addresses are secrets.** They are in no answer, no fact, no column and no log line; a refusal names its rule
  and its message, never its context. The import writes one structured log line (requested, uploaded, already imported,
  rejected by rule, bytes kept, read, process and store times, providers): OpenStay has no metrics platform, and none is added.
- **The checklist names the import first.** The photos step's tool is `upload_listing_photos`; its question gives the types,
  the size (10,485,760 bytes), the room left, and `open_photo_upload_link` and the host's page as the fallback. The server's
  instructions say the same. Publishing still runs on the host's approval, bound to the digest computed as before.
- **`openWorldHint` is the fragment's.** An exposure fragment may say `open_world: true` (false by default): this tool reads
  addresses an outside provider gives.

## Consequences

- A host sends their gallery in one message; an agent that retries after a timeout adds nothing, and two calls at once never
  pass twenty photos. Every imported photo has lost its position and stands upright.
- `add_listing_photo` with `file`, the site's upload and the link keep their behaviour: their photos are not normalised and
  carry no source or hash. Bringing them to the same normaliser is a later change; it needs the suites' placeholder bytes
  replaced by real images.
- sharp is a native dependency: the image installs its prebuilt binaries for the platform `yarn install` runs on.
- Whether ChatGPT's runtime passes the files as its developer documentation says is proved only by a real conversation; the
  suites prove the contract (`tools/list`, the schema, `_meta`) and the server's behaviour behind it. The gallery widget the
  request also describes (a `ui://` resource using `window.openai`) is a later change, once the contract is validated in
  ChatGPT.
