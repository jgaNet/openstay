# 72. A host sets the bank details they are paid on directly, and the traveller of a due booking reads them with a recent change flagged

## Context

Feature 69 (`conventions/storms/payment-instructions.yaml`): a traveller who pays a host by bank transfer needs the host's bank details
from OpenStay, not from a message anyone could have written. The commonest fraud is a bank account swapped at the last minute, so a
recent change must show.

## Decision

- **The details are Payments', with the direct payments** (ADR 40, the storm's hot spot). `BankDetails` is an aggregate, one per host
  (unique on the host), holding the IBAN, the holder and the instant the IBAN took its value. It records `BankDetailsSet`. Only a host sets
  them: Payments asks Accounts through the port `IHosts` it already owns (ADR 31), so no relationship is added.
- **The IBAN is the domain's to validate** (`Iban.ts`): spaces ignored, kept upper-case, two letters, two digits, 11 to 30 letters or
  digits, check digits right by mod 97. The holder is 1 to 100 characters, not only spaces. The transport refuses a missing or mistyped
  field with a 400, the rest is the operation's `InvalidIban` or `InvalidHolder`; a refused value leaves the details as they were.
- **When the IBAN took its value** moves only for another IBAN, the first one included. The same IBAN again, with another holder or not,
  keeps it; the very same details again record nothing. `changedRecently` is true when that instant is less than 168 hours before now,
  now being OpenStay's clock (ADR 59), which the query handler and the command handler take as a constructor dependency.
- **The instructions are read, never copied.** `GET /bookings/{id}/payment-instructions` joins the booking's payment to its host's details
  as they are when read. They exist for the booking's traveller while the payment is `due` and the booking neither lapsed nor was
  cancelled (Payments knows both: `lapsed` and the new `cancelled` of the payment, set when it hears `BookingCancelled`), and only
  once the host has details; otherwise, and to anyone else, host included, they are `404`. The reference is the booking's id.
- **Reading the host's own details** answers `404` while there are none, and `403 NotAHost` to a caller who is not a host, as the payout
  schedule does.
- **Storage.** `bank_details` is saved at the version it was read at (ADR 53); a second first write for one host is a conflict, so it is
  re-decided. `payments.cancelled` is a new column, defaulting to 0.
