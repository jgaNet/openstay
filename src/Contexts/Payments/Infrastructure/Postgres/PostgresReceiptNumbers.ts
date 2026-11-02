import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IReceiptNumbers } from '@Contexts/Payments/Application/Ports/IReceiptNumbers';

/**
 * The receipt counter, in the application's database. `UPDATE … RETURNING` on the one row takes the next number inside the
 * command's transaction: the row is locked until that transaction commits, so two servers never share a number, and a rollback
 * puts the counter back, so no number is skipped.
 */
export class PostgresReceiptNumbers implements IReceiptNumbers {
  constructor(private readonly db: PostgresDatabase) {}

  async next(): Promise<number> {
    const row = (await this.db.writer.get(
      'UPDATE receipt_counters SET last = last + 1 WHERE name = ? RETURNING last',
      'receipts',
    )) as { last: number | string } | undefined;
    if (!row) throw new Error('The receipt counter is missing: the payments schema creates it');
    return Number(row.last);
  }
}
