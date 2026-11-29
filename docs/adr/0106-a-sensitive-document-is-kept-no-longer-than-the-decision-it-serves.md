# 106. A sensitive document is kept no longer than the decision it serves: a listing's verification documents are discarded at the decision

## Context

Request 106 (`conventions/storms/listing-verification-request.yaml`): a host asks for the verification of a listing (ADR 73) with two
documents — a proof of their identity and a proof of the home — an administrator reads them in a queue and verifies the listing with a
note or refuses the request with a reason the host reads. The documents are an identity card, a passport, a tax notice, a lease: the most
sensitive files OpenStay ever receives, and files OpenStay has no use for once the administrator has decided. The storm's last hot spot
asked whether their discarding is a rule for every feature; this record is the answer.

The attachments (Messaging) and the transfer proof (Payments, ADR 76) already keep a file apart from the thing that owns it, under the
file's own id, written in the same transaction as the fact that sent it, and read back as bytes with their type. They are kept for good:
a proof of payment or a message's attachment is part of the record of a stay. A verification document is not.

## Decision

- **A sensitive file is one a person sends so that OpenStay decides something, and that OpenStay has no reason to show anyone once the
  decision is taken.** The verification documents are the first. The attachments and the transfer proof are not: the parties read them as
  part of the stay's record, after any decision.
- **A sensitive file is kept no longer than the decision it serves, and discarded in the same transaction as the decision.** The decision
  records that the files were discarded (`VerificationDocumentsDiscarded`), beside the fact that decided — `ListingVerified` or
  `ListingVerificationRefused` — and the handler deletes the bytes before the transaction commits, so a decision is never durable while the
  files it decided on still are. Only what the administrator wrote stays: the note of ADR 73, or the reason of the refusal. Nothing of the
  files is kept for a later look, in the listing, in the audit log or in a copy.
- **While it serves, a sensitive file is read by whoever decides and by nobody else.** The administrator reads a document back
  (`GET /admin/listings/{id}/verification-documents/{document}`, the bytes with their type); the host who sent it reads what it is — its
  kind, its name, its type, its size, when it was sent — and never its bytes again; anyone else is refused. A document a host replaces
  before asking loses its bytes at once, in the transaction that keeps the new one.
- **The request is the listing's, as the verification is (ADR 73).** `Listing.sendVerificationDocument` keeps one document per kind while
  no request is pending and records `VerificationDocumentSent`; `requestVerification` refuses a kind missing
  (`VerificationDocumentMissing`), a request pending (`VerificationRequestPending`), a listing verified or archived, and records
  `ListingVerificationRequested`; `refuseVerification` refuses where nothing is pending (`VerificationRequestNotPending`) and records
  `ListingVerificationRefused` with the reason (1 to 500 characters, `VerificationRefusalReason`), the administrator and the time; `verify`
  closes a request pending. Who sends and asks is the listing's host or a manager of its organisation, as for every change of a listing;
  who decides is Accounts' answer through `IAdministrators`, awaited as the other administrators' commands (ADR 53, ADR 66). The file is
  a `VerificationDocumentFile`, the shape ADR 76 gave the transfer proof: a PDF, a JPEG or a PNG read from its first bytes, 1 byte to
  5 MB, named with 1 to 200 characters; the kind is `identity` or `home` (`VerificationDocumentKind`).
- **Storage.** The documents are rows of `listing_verification_documents`, replaced as a whole when the listing is saved, as its
  translations are; their bytes are rows of `listing_verification_document_files`, written and deleted by the handlers through the port
  `IVerificationDocumentFiles` in the listing's transaction. Three nullable columns on `listings` keep when the request was made, and the
  reason and time of the last refusal.
- **The audit log is told of the refusal** by `ListingVerificationRefusedHandler`, as `ListingVerifiedHandler` tells it of a verification:
  `AdministratorDecided` with `action: 'listing-verification-refused'`, the listing as subject and the reason as the note. The shared
  kernel's list of actions gains the word; Backoffice keeps the action as a string and needs no change.

## Consequences

- No new context and no new relationship: the storm's links (Accounts → Listings for the administrators, Listings → Backoffice for the
  decision) were declared and carried by ADR 73.
- A host whose request was refused sends their documents again for a new request: nothing of the first ones is kept to be reused. That is
  the rule, not a fault.
- A feature that receives a file to decide on asks first whether the file is sensitive in this record's sense; if it is, it discards the
  file at the decision, in the same transaction, and records that it did. A file the parties read afterwards as part of a record (an
  attachment, a proof of payment, an invoice) is not sensitive in this sense and is kept as ADR 76 keeps the transfer proof.
- The host reads the state of the request on the listing (`GET /listings/{id}/verification`: none, pending with the documents, refused
  with the reason, verified); the listing's own read model is unchanged, and no notice is sent, as the storm decided.
