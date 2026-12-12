import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IInvoiceNumbers } from '@Contexts/Payments/Application/Ports/IInvoiceNumbers';

import { INVOICES_SCHEMA } from './PostgresInvoices';

/**
 * The counter a host's invoice numbers come from: a row per host and year, one more than its last number, taken by an upsert in the
 * transaction of the document it numbers. A rolled-back transaction gives its increment back, so no number is skipped; the row's lock
 * keeps two documents of one host from taking the same number.
 */
export class PostgresInvoiceNumbers implements IInvoiceNumbers {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', INVOICES_SCHEMA);
  }

  async take(hostId: string, year: number): Promise<number> {
    const row = await this.database.get<{ last_number: number }>(
      `INSERT INTO invoice_counter (host_id, year, last_number) VALUES (?, ?, 1)
       ON CONFLICT (host_id, year) DO UPDATE SET last_number = invoice_counter.last_number + 1 RETURNING last_number`,
      hostId,
      year,
    );
    return row!.last_number;
  }
}
