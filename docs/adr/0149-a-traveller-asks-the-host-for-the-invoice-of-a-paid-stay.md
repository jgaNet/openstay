# 149. A traveller asks the host for the invoice of a paid stay; it is issued in the host's name and never changes

Date: 2026-12-12. **Accepted**, by the maintainer, in the session of the traveller-invoices storm. Builds on ADR 40 (a stay
declared paid directly), ADR 36 (a host's refunds) and ADR 46's receipts, which stay what they were: the record of a
movement of money, not an invoice.

## Context

The maintainer asked that a traveller be able to get an invoice for their stay. OpenStay takes no commission and sells
nothing: the stay is the host's sale, so the invoice is the host's, issued to the traveller. Many hosts are private persons
who have never issued one; some are professionals with a registration and a VAT number, whose trader information shown on
listings is not always what their invoices carry.

## Decision

- **The invoice is the host's, the seller's, issued to the traveller** (Payments, aggregate `Invoice`). The traveller asks
  for it (`RequestInvoice`, `POST /bookings/{param}/invoice`), addressed to whom they say: a person or a company, a name,
  an address and, if they give one, a VAT number (`InvalidInvoiceAddressee` otherwise). Only the stay's traveller asks
  (`NotTheStayTraveller`), once the stay is paid by card or declared paid directly (`StayNotPaid`); a free stay sells nothing
  and has none (`FreeStayNotInvoiced`); a stay has one invoice (`InvoiceAlreadyRequested`).
- **Its lines are the booking's**, read from Booking's read model through a port Payments owns, `StayInvoiceLines` (a new
  contract of the existing owned-port relationship Booking → Payments), and **its total is what the traveller paid**, all
  taxes included, with no VAT breakdown in this first version. When the booking's lines no longer add up to what was paid
  (a stay moved to another total), the invoice carries one line for the stay.
- **It is issued under the details the host declared** (`InvoicingDetails`, one per host: a name, an address, a
  registration and a VAT number when they have them, and a VAT mention, by default « TVA non applicable »;
  `DeclareInvoicingDetails`, `PUT /hosts/me/invoicing-details`; `InvalidInvoicingDetails`). The invoice copies them when it
  is issued: a later change reaches only the invoices issued after it.
- **A host who has declared none is waited for.** The invoice records `InvoiceAwaitingHost`; when the host declares their
  details (`InvoicingDetailsDeclared`), every document that waited for them is issued, in the order it was asked for.
- **Numbering: one sequence per host and per year** (`2026-0001`), invoices and credit notes in it together, with no gap: the
  number is taken from a counter row per host and year, in the transaction that issues the document, so a rolled-back
  issue gives its number back (as the receipts' counter does, feature 46).
- **An issued invoice never changes.** A refund that succeeds on an invoiced stay is a credit note against it, in the same
  sequence, for the amount refunded (`CreditNoteIssued`): at once when the invoice is issued, waiting with it while it
  waits. A refund that succeeded before the invoice was asked for is credited with it. One credit note per refund.
- **The traveller corrects to whom it is addressed** (`CorrectInvoice`, `POST /bookings/{param}/invoice/correction`, the
  same body as asking for it). An invoice that still waits for its host has no number: it is addressed anew in place and
  nothing is issued. An issued one never changes: a credit note cancels what is left of it (its total less the credit notes
  already issued against it), and a new invoice, addressed anew, replaces it for that amount (`CreditNoteIssued`, then
  `InvoiceIssued`, numbered in that order in the host's sequence, under the details the host declares now). The new invoice
  says which one it replaces, the replaced one stays readable and says which one replaced it, and a later refund is
  credited against the invoice that stands. A stay whose invoice nobody asked for has none to correct
  (`NoInvoiceToCorrect`); an invoice wholly credited has nothing left to correct (`InvoiceFullyCredited`).
- **Payments tells Notifications** in its public words, through two integration events in the shared kernel,
  `InvoiceAwaitingHost` and `InvoiceIssued`, each with the invoice's id: the host is told once that an invoice waits for
  their details, and the traveller once that it was issued. This is **a new relationship, Payments → Notifications**
  (published language, anti-corruption layer on Notifications' side), declared in the context map with this record. Neither
  notice is switched off by a preference: the invoice is owed to the traveller.
- **The form is a printable page of the site** (`/invoice/?booking=…`), which the browser saves as a PDF; the traveller,
  the host and the members of the listing's organisation read it (`GetInvoice`, `GET /bookings/{param}/invoice`); a host
  lists what was issued in their name (`GetIssuedInvoices`, `GET /hosts/me/invoices`). The assistant reads and asks for the
  same invoice (`get_invoice`, `request_invoice`, `correct_invoice`, `get_issued_invoices`, `get_invoicing_details`,
  `declare_invoicing_details`).

## Consequences

- A host liable to VAT has no breakdown of it yet: the mention they choose says how the amounts are taxed. A breakdown is a
  later decision.
- A stay may carry several invoices over time, one standing and the ones it replaced: the rule « one invoice per stay »
  is one invoice that stands, which the database holds with a unique index on the stay's invoices not replaced.
- The receipts of ADR 46 stay as they were, numbered in OpenStay's own sequence: a receipt says money moved, an invoice
  says what was sold and by whom.
