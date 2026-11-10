# 56. Attachments are the conversation's uploads, and their bytes sit behind a port Messaging owns

## Context

Request 54 (`conventions/storms/attachments.yaml`) lets whoever writes in a conversation upload a PDF, a JPEG or a PNG and attach it to
a message, and lets only the conversation's readers download it. Who reads a conversation is Messaging's fact already (ADR 54, ADR 55),
so the storm adds no context and no relationship: the listing's host and the organisation's roles come through `IListingHosts`, as
before.

## Decision

- **The conversation holds its uploads.** `Conversation.upload` checks the name (1 to 200 characters) and the bytes (1 byte to 5 MB),
  reads the type from the first bytes (`%PDF-`, `FF D8 FF`, the eight PNG bytes; never the name) and records the upload with its id,
  its uploader and no message. `Conversation.send` attaches the uploads named: each the sender's own, of this conversation, and not
  attached yet, once; anything else is refused with `NotYourAttachment` or `AttachmentAlreadyAttached`, and the message with it.
- **The bytes sit behind `IAttachmentFiles`**, a port in Messaging's Application layer. Its adapter `PostgresAttachmentFiles` keeps
  them in the `attachment_files` table for the benchmark. The upload's handler writes the bytes and the conversation in the same
  transaction, so a refused upload stores nothing. A future store (object storage) replaces the adapter, not the aggregate.
- **Upload is a command answered at once**: `POST /conversations/{id}/attachments?name=` with the file as the body answers `201 { id,
  type, size }` through `awaitCommand`, or the refusal named by the rule that refused it.
- **Download is a query.** Once attached, the conversation's readers download the file (the rule `GetConversation` applies); until
  then only its uploader does; to anyone else, and for an id that is not there, `404`.
- **The body limit is the largest file.** The octet-stream parser is scoped to the conversation routes, and its `bodyLimit` is
  5,242,880 bytes, so a larger body is answered `413` by the transport before it is read.

## Consequences

- A body over 5 MB is refused with `413` and no rule name: the transport refuses it before the domain sees it. Every other refusal
  names its rule. A client that needs the name for a 413 reads the limit from this record.
- The bytes are in the database, so every server on it serves every file, and a restart keeps them. The cost is the database's size;
  it is the benchmark's choice, not the architecture's.
- Attachments are never removed or edited; a deletion or a replacement is another feature.
