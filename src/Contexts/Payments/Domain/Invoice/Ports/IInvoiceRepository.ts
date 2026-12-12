import { IResult } from '@Architecture/Domain';

import { Invoice } from '@Contexts/Payments/Domain/Invoice/Invoice';

/**
 * Loads and saves the invoices and credit notes. A stay has one invoice, a refund one credit note: a second is a conflict. A document
 * that waits for its host is saved again, at the version it was read at, once issued.
 */
export interface IInvoiceRepository {
  /** The stay's invoice, the credit notes aside; null while none was asked for. */
  findInvoiceByBooking(bookingId: string): Promise<Invoice | null>;
  /** Every document of the host that waits for them, invoices and credit notes, in the order they were asked for. */
  findAwaitingByHost(hostId: string): Promise<Invoice[]>;
  /** Whether a credit note was already issued, or waits, for the refund: one per refund. */
  hasCreditNoteFor(refundId: string): Promise<boolean>;
  save(invoice: Invoice): Promise<IResult<undefined>>;
}
