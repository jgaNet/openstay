# 130. A host adds photos through an upload link, or a file the assistant passes

## Context

The photos of a listing come in through the assistant first and the site as the fallback (ADR 108): `add_listing_photo`
takes the public https address of an image, and a photo the host holds as a file is uploaded on the host's page of the
site. On 8 December 2026 the owner said that neither Claude nor ChatGPT could add the photos a host sends them. Both
assistants see an image the host sends, but neither can pass it to a tool as an address. ChatGPT lets a tool declare an
argument as a file (`openai/fileParams`), and then gives the tool a temporary download address. The site's page asked the
host to sign in again, on the device that holds the photos, usually a phone. The session of the same day
(`conventions/storms/photo-upload-links.yaml`) decided what follows.

## Decision

- **An upload link, for every assistant.** The host, or a manager of its organisation, opens an upload link for a
  listing (`OpenPhotoUploadLink`, `POST /listings/{id}/photo-upload-link/open`, answered at once with `{ url, expiresAt }`).
  Whoever holds the link adds photos to that one listing from their device without signing in
  (`AddListingPhotoByLink`, `POST /photo-upload-links/{secret}/photos`, a command anyone may send: the link carries its own
  proof, API-CALLER-AT-TRANSPORT). The link adds photos and does nothing else: ordering and removing stay with the host,
  signed in.
- **Thirty minutes, as many sends as the listing takes.** A link is valid thirty minutes from when it is opened, for as many
  photos as the listing still takes (twenty in all, `TooManyPhotos`). Past that, a send is refused by name
  (`PhotoUploadLinkExpired`).
- **A fact of the listing, one at a time.** The listing holds one link. Opening a new one closes the one before, and the
  host may close it (`ClosePhotoUploadLink`). Each change is a fact (`PhotoUploadLinkOpened`, `PhotoUploadLinkClosed`),
  and neither fact carries the secret. A send through a link that was closed or replaced is `PhotoUploadLinkClosed`; one
  through a link nobody opened is `PhotoUploadLinkNotFound`. Every link ever opened is kept with its listing, so that the
  two refusals stay apart.
- **The secret is random, behind a port.** `IPhotoUploadSecrets` draws 160 random bits as 40 hexadecimal digits. The
  listing validates the secret: at least 32 letters and digits, never containing its id (DOMAIN-NON-DETERMINISM). The page
  the link opens carries the secret in its fragment (`/photos/#<secret>`), so it reaches the page and never a server's log.
  The page reads the link (`GetPhotoUploadLink`, `GET /photo-upload-links/{secret}`: the listing's title, its photos, how
  many more it takes, until when) and sends each file as its own command.
- **One behaviour of the listing.** A photo added through a link ends in the same behaviour as the host's, with the same
  checks and the same fact (`ListingPhotoAdded`). The bytes go to the store and are removed again on a refusal, as ADR 108
  decided. The link itself is checked before the bytes are stored, and again by the listing.
- **ChatGPT passes the file; nothing in the model changes.** `add_listing_photo` takes either `url` or `file`, and its
  fragment declares `file` as a file argument (`file_params`, published as `openai/fileParams` in the tool's `_meta`).
  ChatGPT gives the file as `{ download_url, file_id, mime_type, file_name }`. OpenStay fetches the `download_url` as it
  fetches any address (`AddListingPhotoFromUrl`, ADR 108's guards), so the same rules apply.
- **The fallback is the link.** When `add_listing_photo` is refused for an address OpenStay may not fetch or cannot reach,
  the MCP channel opens an upload link and puts its address in the refusal's `uploadPage`. The server's instructions and
  the listing checklist name `open_photo_upload_link` for a photo the assistant cannot pass. The site's page stays, for a
  host who is signed in.

## Consequences

- A host on a phone adds photos in two taps from any assistant, with no new account step. A link that leaks is useful for
  thirty minutes and only to add photos, and the host closes it by opening another.
- How ChatGPT passes a file was read from OpenAI's community forum, not from its official reference, and one thread reports
  that the mobile app passes an incomplete reference. If ChatGPT gives no download address, the tool is refused as for any
  address it cannot fetch, and the refusal carries an upload link.
- Claude gets the link only: it has no way yet to give a tool a file the person sent. Should one come, it is an argument of
  `add_listing_photo` declared in its fragment, as here.
