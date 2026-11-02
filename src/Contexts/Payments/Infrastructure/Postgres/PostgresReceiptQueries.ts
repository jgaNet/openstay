import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IReceiptQueries } from '@Contexts/Payments/Application/Ports/IReceiptQueries';
import { ReceiptView } from '@Contexts/Payments/Application/ReadModel/ReceiptView';

type Row = {
  number: number | string;
  kind: 'payment' | 'refund';
  booking_id: string;
  amount: number | string;
  at: string;
};

/** What Payments reads of receipts, from the reader connection: committed rows only, the most recent number first. */
export class PostgresReceiptQueries implements IReceiptQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async ofTraveller(travellerId: string): Promise<ReceiptView[]> {
    const rows = (await this.db.reader.all(
      'SELECT number, kind, booking_id, amount, at FROM payment_receipts WHERE traveller_id = ? ORDER BY number DESC',
      travellerId,
    )) as Row[];
    return rows.map(row => ({
      number: Number(row.number),
      kind: row.kind,
      bookingId: row.booking_id,
      amount: Number(row.amount),
      at: row.at,
    }));
  }
}
