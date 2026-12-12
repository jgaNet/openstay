import { InvoiceDocumentView, StayInvoiceView } from '@Contexts/Payments/Domain/Invoice/InvoiceReadModels';

/** The invoices and credit notes as read models. Never an aggregate. */
export interface IInvoiceQueries {
  /** The stay's invoice with its credit notes, and who may read it; null while none was asked for. */
  findByBooking(bookingId: string): Promise<(StayInvoiceView & { hostId: string; travellerId: string }) | null>;
  /** The documents the host issued, invoices and credit notes, the most recent first. */
  findIssuedByHost(hostId: string): Promise<InvoiceDocumentView[]>;
}
