import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ReceiptKind, ReceiptView } from '@Contexts/Payments/Domain/Receipt/ReceiptReadModels';
import { IReceiptQueries } from '@Contexts/Payments/Domain/Receipt/Ports/IReceiptQueries';

import { RECEIPTS_SCHEMA } from './PostgresReceipts';

type ReceiptViewRow = {
  number: number;
  kind: ReceiptKind;
  booking_id: string;
  amount: number;
  at: string;
};

/** The receipts a traveller reads: the most recent first, which is the highest number first (feature 46). */
export class PostgresReceiptQueries implements IReceiptQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', RECEIPTS_SCHEMA);
  }

  async findViewsByTraveller(travellerId: string): Promise<ReceiptView[]> {
    const rows = await this.database.all<ReceiptViewRow>(
      'SELECT number, kind, booking_id, amount, at FROM receipts WHERE traveller_id = ? ORDER BY number DESC',
      travellerId,
    );
    return rows.map(row => ({
      number: row.number,
      kind: row.kind,
      bookingId: row.booking_id,
      amount: row.amount,
      at: row.at,
    }));
  }
}
