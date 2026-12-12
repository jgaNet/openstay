import { DomainEvent } from '@Architecture/Domain';

/**
 * A traveller asked for the invoice of a paid stay whose host has not declared their invoicing details yet: it waits for them, and the
 * host is told (traveller invoices).
 */
export class InvoiceAwaitingHostEvent extends DomainEvent<{
  invoiceId: string;
  bookingId: string;
  hostId: string;
  travellerId: string;
}> {}

/** An invoice was issued in the host's name, under the number of the host's sequence for the year (traveller invoices). */
export class InvoiceIssuedEvent extends DomainEvent<{
  invoiceId: string;
  bookingId: string;
  hostId: string;
  travellerId: string;
  number: string;
  total: number;
  currency: string;
}> {}

/** A credit note was issued for a refund that succeeded on an invoiced stay, in the same sequence as the invoice (traveller invoices). */
export class CreditNoteIssuedEvent extends DomainEvent<{
  invoiceId: string;
  creditedInvoiceId: string;
  bookingId: string;
  hostId: string;
  travellerId: string;
  number: string;
  total: number;
  currency: string;
}> {}
