# 76. A proof of a direct transfer holds the lapse while the host side checks it, and never verifies a payment

## Context

Request 73 (`conventions/storms/transfer-proof.yaml`): a traveller who paid by bank transfer wants to show it and keep the booking while the
host checks; the host says whether the money came, and OpenStay never claims to know. Payments keeps the booking's payment (ADR 32) and a host
may already declare it paid directly (ADR 40); the lapse of an unpaid booking is Booking's own rule (ADR 34).

## Decision

- The proof belongs to the booking's `Payment`: `sendTransferProof` keeps one proof per payment, from its traveller, while the payment is due
  and the booking neither lapsed nor was cancelled. The file is a PDF, a JPEG or a PNG read from its first bytes, 1 byte to 5 MB, named with
  1 to 255 characters (`TransferProofFile`); its bytes are kept apart, under the proof's own id, in `transfer_proof_files`, written in the
  same transaction as the payment. The proof's id is born in Payments and is the id `POST /bookings/{id}/transfer-proof` answers.
- Payments tells Booking `TransferProofSent` and, when the host side contests, `TransferContested` (SharedKernel, `PaymentIntegrationEvents`),
  each with the proof's id, the booking and the time. Booking holds and resumes the lapse on them: the lapse stays Booking's rule, and a
  contested booking lapses under its original `dueBy`.
- Confirming declares the payment exactly as ADR 40 does — `PaymentDeclared`, then `BookingDeclaredPaid` — and records `TransferConfirmed`. The
  host of the listing, or a manager of its organisation, confirms or contests (`IListingActors.managesListing`); its host side downloads the
  proof (`seesListing`), as does the traveller; to anyone else the proof does not exist.
- `unconfirmed` is never stored: the read model reads a proof still `proof-sent` as `unconfirmed` once `TRANSFER_CONFIRM_DAYS` days (7 when
  not set) have passed since it was sent, on OpenStay's clock, which the composition root gives `PostgresPaymentQueries`. Nobody acts, and
  the host side may still confirm or contest it.
- While a proof waits for the host side, paying through the provider is refused (`PaymentTransferAwaitingHost`), in the handler before the
  provider is asked and in `Payment.start`.

## Consequences

- `verified` is still true only for a payment the provider said succeeded: neither a proof nor a payment declared from it verifies anything.
- A payment's read model carries `transfer`, null while no proof was sent; Booking shows it as the payment's `transfer`.
- A host who declares a booking paid directly while a proof waits leaves the proof `proof-sent`; confirming it afterwards records only
  `TransferConfirmed`, the payment being declared already.
