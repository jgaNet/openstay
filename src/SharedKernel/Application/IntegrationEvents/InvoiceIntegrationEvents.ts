import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * A traveller asked for the invoice of a paid stay whose host has not declared their invoicing details yet (traveller invoices, ADR 149):
 * the invoice waits for them, and Notifications tells the host. `invoiceId` is the id the invoice was born with in Payments. Delivery is
 * at least once: the host is told once per invoice.
 */
export interface InvoiceAwaitingHostPayload {
  invoiceId: string;
  bookingId: string;
  /** The host who sells the stay, who is told. */
  hostId: string;
  travellerId: string;
}

export class InvoiceAwaitingHostIntegrationEvent extends IntegrationEvent<InvoiceAwaitingHostPayload> {}

/**
 * An invoice was issued in the host's name for a stay (traveller invoices, ADR 149): Notifications tells the traveller it is ready.
 * `invoiceId` is the id the invoice was born with in Payments; `number` is the one it carries in the host's sequence (2026-0001).
 * Delivery is at least once: the traveller is told once per invoice.
 */
export interface InvoiceIssuedPayload {
  invoiceId: string;
  bookingId: string;
  hostId: string;
  /** The traveller who asked for it, who is told. */
  travellerId: string;
  number: string;
}

export class InvoiceIssuedIntegrationEvent extends IntegrationEvent<InvoiceIssuedPayload> {}
