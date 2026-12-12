import { InvoiceSeller } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetails';

/** An invoice, or a credit note that takes back part of one for a refund (traveller invoices). */
export type InvoiceKind = 'invoice' | 'credit-note';

/** `awaiting-host` until the host has declared their invoicing details, then `issued`, numbered, and never changed again. */
export type InvoiceStatus = 'awaiting-host' | 'issued';

/** Whom an invoice is addressed to, as the traveller said when asking for it. */
export interface InvoiceAddressee {
  kind: 'person' | 'company';
  name: string;
  address: string;
  vatNumber: string | null;
}

/** One line of an invoice, in cents, as the booking kept it; a discount is a negative line. */
export interface InvoiceLine {
  label: string;
  amount: number;
}

/** The stay an invoice is for. */
export interface InvoiceStay {
  checkIn: string;
  checkOut: string;
  guests: number;
}

/**
 * An invoice or a credit note as a page prints it. `number` and `issuedAt` are null, and `seller` too, while it waits for the host.
 * Every amount is in cents, all taxes included; a credit note's lines and total are positive, its kind says they are taken back.
 */
export interface InvoiceDocumentView {
  id: string;
  kind: InvoiceKind;
  status: InvoiceStatus;
  number: string | null;
  issuedAt: string | null;
  requestedAt: string;
  bookingId: string;
  /** The invoice a credit note takes back from, null for an invoice. */
  creditedNumber: string | null;
  /** The invoice this one cancels and replaces, when it corrects one; null otherwise. */
  replacesNumber: string | null;
  /** The invoice that replaced this one once it was corrected; null while it stands. */
  replacedByNumber: string | null;
  seller: InvoiceSeller | null;
  billedTo: InvoiceAddressee;
  stay: InvoiceStay;
  lines: InvoiceLine[];
  total: number;
  currency: string;
}

/**
 * A stay's invoice as it stands, with every credit note of the stay, oldest first, and the invoices it replaced once corrected, the most
 * recent first, as the traveller and the host read them.
 */
export interface StayInvoiceView extends InvoiceDocumentView {
  creditNotes: InvoiceDocumentView[];
  replaced: InvoiceDocumentView[];
}
