import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IReceiptNumbers } from '@Contexts/Payments/Application/Ports/IReceiptNumbers';

import { RECEIPTS_SCHEMA } from './PostgresReceipts';

/**
 * The counter the receipt numbers come from: one more than the last number taken, taken as an UPDATE in the transaction of the success it
 * numbers (feature 46). The UPDATE holds the counter's row until the transaction ends, under either write lock (ADR 217), so the numbers
 * follow the order the successes were handled, across processes; a rolled-back transaction gives its increment back, so no number is
 * skipped.
 */
export class PostgresReceiptNumbers implements IReceiptNumbers {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', RECEIPTS_SCHEMA);
  }

  async take(): Promise<number> {
    const row = await this.database.get<{ last_number: number }>(
      'UPDATE receipt_counter SET last_number = last_number + 1 WHERE id = 1 RETURNING last_number',
    );
    return row!.last_number;
  }
}
