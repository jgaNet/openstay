import { IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IReceipts } from '@Contexts/Payments/Application/Ports/IReceipts';
import { IReceiptQueries } from '@Contexts/Payments/Application/Ports/IReceiptQueries';
import { ReceiptReadModel } from '@Contexts/Payments/Application/ReadModel/ReceiptReadModel';
import { Receipt } from '@Contexts/Payments/Domain/Receipt/Receipt';
import { IReceiptRecords } from '@Contexts/Payments/Domain/Receipt/Ports/IReceiptRecords';

type Row = {
  number: number;
  kind: string;
  booking_id: string;
  amount: number;
  at: string;
};

/**
 * The receipts, in the application's database (feature 46, ADR 50). The number is taken from a one-row counter with an upsert: the
 * statement locks that row until the transaction ends, so the numbers are taken one transaction at a time, and a transaction that rolls
 * back gives its number back. Nothing is numbered from a database sequence, which a rollback would leave with a gap.
 */
export class PostgresReceipts implements IReceipts, IReceiptQueries, IReceiptRecords {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS payments',
      `CREATE TABLE IF NOT EXISTS payments.receipt_counter (
        id INTEGER PRIMARY KEY,
        last INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS payments.receipts (
        id TEXT PRIMARY KEY,
        number INTEGER NOT NULL UNIQUE,
        kind TEXT NOT NULL,
        booking_id TEXT NOT NULL,
        payer_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        at TEXT NOT NULL,
        provider_event_id TEXT NOT NULL UNIQUE
      )`,
      'CREATE INDEX IF NOT EXISTS receipts_by_payer ON payments.receipts (payer_id, number)',
    );
  }

  async nextNumber(): Promise<number> {
    const { rows } = await this.database.query<{ last: number }>(
      `INSERT INTO payments.receipt_counter (id, last) VALUES (1, 1)
       ON CONFLICT (id) DO UPDATE SET last = payments.receipt_counter.last + 1
       RETURNING last`,
      [],
    );
    return rows[0].last;
  }

  async save(receipt: Receipt): Promise<IResult<unknown>> {
    await this.database.query(
      `INSERT INTO payments.receipts (id, number, kind, booking_id, payer_id, amount, at, provider_event_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        receipt._id.value,
        receipt.number,
        receipt.kind,
        receipt.bookingId,
        receipt.payerId,
        receipt.amount,
        receipt.at,
        receipt.providerEventId,
      ],
    );
    return Result.ok();
  }

  async listForPayer(payerId: string): Promise<ReceiptReadModel[]> {
    const { rows } = await this.database.query<Row>(
      'SELECT number, kind, booking_id, amount, at FROM payments.receipts WHERE payer_id = $1 ORDER BY number DESC',
      [payerId],
    );
    return rows.map(row => ({
      number: row.number,
      kind: row.kind as ReceiptReadModel['kind'],
      bookingId: row.booking_id,
      amount: row.amount,
      at: row.at,
    }));
  }
}
