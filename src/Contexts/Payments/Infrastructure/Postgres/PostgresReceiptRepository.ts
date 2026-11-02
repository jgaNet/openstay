import { IResult, Result, ConcurrencyConflictException } from '@Architecture/Domain';

import { isUniqueViolation, type PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Receipt } from '@Contexts/Payments/Domain/Receipt/Receipt';
import { IReceiptRepository } from '@Contexts/Payments/Domain/Receipt/Ports/IReceiptRepository';

/**
 * Receipts in the application's database, written in the transaction that numbers them. A second receipt for the same provider's
 * fact is a unique violation: a conflict, so the command runs again on fresh state and finds the fact already numbered.
 */
export class PostgresReceiptRepository implements IReceiptRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async hasFact(fact: string): Promise<boolean> {
    const row = await this.db.writer.get('SELECT 1 AS found FROM payment_receipts WHERE fact = ?', fact);
    return row !== undefined;
  }

  async save(receipt: Receipt): Promise<IResult<unknown>> {
    const s = receipt.toSnapshot();
    try {
      await this.db.writer.run(
        'INSERT INTO payment_receipts (id, number, fact, kind, booking_id, traveller_id, amount, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        s.id,
        s.number,
        s.fact,
        s.kind,
        s.bookingId,
        s.travellerId,
        s.amount,
        s.at,
      );
      return Result.ok();
    } catch (error) {
      if (isUniqueViolation(error)) {
        return Result.fail(
          new ConcurrencyConflictException(
            'Payments',
            'The receipt for this fact was numbered by another transaction',
            {
              fact: s.fact,
            },
          ),
        );
      }
      return Result.fail(error);
    }
  }
}
