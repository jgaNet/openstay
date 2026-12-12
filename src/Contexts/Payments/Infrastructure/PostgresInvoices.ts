import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Invoice, InvoiceSnapshot } from '@Contexts/Payments/Domain/Invoice/Invoice';
import { InvoiceDocumentView, StayInvoiceView } from '@Contexts/Payments/Domain/Invoice/InvoiceReadModels';
import { IInvoiceQueries } from '@Contexts/Payments/Domain/Invoice/Ports/IInvoiceQueries';
import { IInvoiceRepository } from '@Contexts/Payments/Domain/Invoice/Ports/IInvoiceRepository';

/**
 * The invoices and credit notes (traveller invoices), and the counter their numbers come from: one row per host and year, its last
 * number. A stay has one invoice and a refund one credit note, which the unique indexes hold. The addressee, the seller, the stay and
 * the lines are kept as JSON, as they were when the document was asked for or issued: they never change after.
 */
export const INVOICES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS invoice_counter (
    host_id TEXT NOT NULL,
    year INTEGER NOT NULL,
    last_number INTEGER NOT NULL,
    PRIMARY KEY (host_id, year)
  );
  CREATE TABLE IF NOT EXISTS invoices (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    credited_invoice_id TEXT,
    refund_id TEXT,
    number TEXT,
    issued_at TEXT,
    requested_at TEXT NOT NULL,
    seller TEXT,
    billed_to TEXT NOT NULL,
    stay TEXT NOT NULL,
    lines TEXT NOT NULL,
    total INTEGER NOT NULL,
    currency TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS invoices_one_per_stay ON invoices (booking_id) WHERE kind = 'invoice';
  CREATE UNIQUE INDEX IF NOT EXISTS invoices_one_per_refund ON invoices (refund_id) WHERE refund_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS invoices_by_host ON invoices (host_id, status);
`;

type Row = {
  id: string;
  kind: InvoiceSnapshot['kind'];
  status: InvoiceSnapshot['status'];
  booking_id: string;
  host_id: string;
  traveller_id: string;
  credited_invoice_id: string | null;
  refund_id: string | null;
  number: string | null;
  issued_at: string | null;
  requested_at: string;
  seller: string | null;
  billed_to: string;
  stay: string;
  lines: string;
  total: number;
  currency: string;
  version: number;
};

/**
 * The invoices in the database. A new document is written at version 0 and stored at 1; one that waited and is now issued is stored at
 * the version it was read at plus one, only if the row is still at that version (a conflict otherwise, and so is a second invoice for a
 * stay or a second credit note for a refund).
 */
export class PostgresInvoices implements IInvoiceRepository, IInvoiceQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', INVOICES_SCHEMA);
  }

  async findInvoiceByBooking(bookingId: string): Promise<Invoice | null> {
    const row = await this.database.get<Row>(
      "SELECT * FROM invoices WHERE booking_id = ? AND kind = 'invoice'",
      bookingId,
    );
    return row ? Invoice.fromSnapshot(toSnapshot(row)) : null;
  }

  async findAwaitingByHost(hostId: string): Promise<Invoice[]> {
    const rows = await this.database.all<Row>(
      "SELECT * FROM invoices WHERE host_id = ? AND status = 'awaiting-host' ORDER BY seq",
      hostId,
    );
    return rows.map(row => Invoice.fromSnapshot(toSnapshot(row)));
  }

  async hasCreditNoteFor(refundId: string): Promise<boolean> {
    return (await this.database.get('SELECT 1 FROM invoices WHERE refund_id = ?', refundId)) !== undefined;
  }

  async save(invoice: Invoice): Promise<IResult<undefined>> {
    const s = invoice.toSnapshot();
    try {
      const changes =
        invoice.version === 0
          ? await this.database.run(
              `INSERT INTO invoices (id, kind, status, booking_id, host_id, traveller_id, credited_invoice_id, refund_id, number,
                                     issued_at, requested_at, seller, billed_to, stay, lines, total, currency, version)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
              s.id,
              s.kind,
              s.status,
              s.bookingId,
              s.hostId,
              s.travellerId,
              s.creditedInvoiceId,
              s.refundId,
              s.number,
              s.issuedAt,
              s.requestedAt,
              s.seller ? JSON.stringify(s.seller) : null,
              JSON.stringify(s.billedTo),
              JSON.stringify(s.stay),
              JSON.stringify(s.lines),
              s.total,
              s.currency,
            )
          : await this.database.run(
              'UPDATE invoices SET status = ?, number = ?, issued_at = ?, seller = ?, version = ? WHERE id = ? AND version = ?',
              s.status,
              s.number,
              s.issuedAt,
              s.seller ? JSON.stringify(s.seller) : null,
              invoice.version + 1,
              s.id,
              invoice.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'An invoice changed under this write', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  async findByBooking(bookingId: string): Promise<(StayInvoiceView & { hostId: string; travellerId: string }) | null> {
    const rows = await this.database.all<Row>('SELECT * FROM invoices WHERE booking_id = ? ORDER BY seq', bookingId);
    const invoice = rows.find(row => row.kind === 'invoice');
    if (!invoice) return null;
    const view = toView(invoice, null);
    return {
      ...view,
      hostId: invoice.host_id,
      travellerId: invoice.traveller_id,
      creditNotes: rows.filter(row => row.kind === 'credit-note').map(row => toView(row, view.number)),
    };
  }

  async findIssuedByHost(hostId: string): Promise<InvoiceDocumentView[]> {
    const rows = await this.database.all<Row & { credited_number: string | null }>(
      `SELECT i.*, c.number AS credited_number FROM invoices i LEFT JOIN invoices c ON c.id = i.credited_invoice_id
        WHERE i.host_id = ? AND i.status = 'issued' ORDER BY i.issued_at DESC, i.number DESC`,
      hostId,
    );
    return rows.map(row => toView(row, row.credited_number));
  }
}

function toSnapshot(row: Row): InvoiceSnapshot {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    bookingId: row.booking_id,
    hostId: row.host_id,
    travellerId: row.traveller_id,
    creditedInvoiceId: row.credited_invoice_id,
    refundId: row.refund_id,
    number: row.number,
    issuedAt: row.issued_at,
    requestedAt: row.requested_at,
    seller: row.seller ? JSON.parse(row.seller) : null,
    billedTo: JSON.parse(row.billed_to),
    stay: JSON.parse(row.stay),
    lines: JSON.parse(row.lines),
    total: Number(row.total),
    currency: row.currency,
    version: row.version,
  };
}

function toView(row: Row, creditedNumber: string | null): InvoiceDocumentView {
  const s = toSnapshot(row);
  return {
    id: s.id,
    kind: s.kind,
    status: s.status,
    number: s.number,
    issuedAt: s.issuedAt,
    requestedAt: s.requestedAt,
    bookingId: s.bookingId,
    creditedNumber: s.kind === 'credit-note' ? creditedNumber : null,
    seller: s.seller,
    billedTo: s.billedTo,
    stay: s.stay,
    lines: s.lines,
    total: s.total,
    currency: s.currency,
  };
}
