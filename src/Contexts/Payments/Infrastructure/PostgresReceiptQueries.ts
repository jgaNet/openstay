import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ReceiptKind, ReceiptView } from '@Contexts/Payments/Domain/Receipt/ReceiptReadModels';
import { IReceiptQueries } from '@Contexts/Payments/Domain/Receipt/Ports/IReceiptQueries';

import { RECEIPTS_SCHEMA } from './PostgresReceipts';

type ReceiptViewRow = {
  number: number;
  kind: ReceiptKind;
  booking_id: string;
  amount: number;
  currency: string;
  card_fee: number;
  at: string;
};

/** The receipts a traveller reads: the most recent first, which is the highest number first (feature 46). */
export class PostgresReceiptQueries implements IReceiptQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', RECEIPTS_SCHEMA);
  }

  async findViewsByTraveller(travellerId: string): Promise<ReceiptView[]> {
    const rows = await this.database.all<ReceiptViewRow>(
      `SELECT r.number, r.kind, r.booking_id, r.amount, COALESCE(p.currency, 'EUR') AS currency,
              CASE WHEN r.kind = 'payment' THEN COALESCE(p.card_fee, 0) ELSE 0 END AS card_fee, r.at
         FROM receipts r LEFT JOIN payments p ON p.booking_id = r.booking_id
        WHERE r.traveller_id = ? ORDER BY r.number DESC`,
      travellerId,
    );
    return rows.map(row => ({
      number: row.number,
      kind: row.kind,
      bookingId: row.booking_id,
      amount: row.amount,
      currency: row.currency,
      cardFee: Number(row.card_fee),
      at: row.at,
    }));
  }
}
