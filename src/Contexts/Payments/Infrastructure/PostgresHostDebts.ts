import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { HostDebt, HostDebtMovement } from '@Contexts/Payments/Domain/HostDebt/HostDebt';
import { HostDebtMovementKind } from '@Contexts/Payments/Domain/HostDebt/HostDebtReadModels';
import { IHostDebtRepository } from '@Contexts/Payments/Domain/HostDebt/Ports/IHostDebtRepository';

/**
 * What hosts owe Akoste (ADR 161): a row per host and currency, unique on the pair, with what is owed now for the read side; and its
 * movements, rows of their own, only ever added.
 */
export const HOST_DEBTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS host_debts (
    id TEXT PRIMARY KEY,
    host_id TEXT NOT NULL,
    currency TEXT NOT NULL,
    owed INTEGER NOT NULL,
    version INTEGER NOT NULL,
    UNIQUE (host_id, currency)
  );
  CREATE TABLE IF NOT EXISTS host_debt_movements (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    debt_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount INTEGER NOT NULL,
    booking_id TEXT,
    refund_id TEXT,
    payout_id TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS host_debt_movements_by_debt ON host_debt_movements (debt_id, seq);
`;

type HostDebtRow = { id: string; host_id: string; currency: string; version: number };
type MovementRow = {
  id: string;
  kind: HostDebtMovementKind;
  amount: number;
  booking_id: string | null;
  refund_id: string | null;
  payout_id: string;
  at: string;
};

/**
 * The hosts' debts in the database. A new debt is written at version 0 and stored at 1; a second debt for the same host and currency
 * written at once is refused as a conflict, so the command is decided again on the one stored. Each change after that is stored at the
 * version it was read at plus one, and only if the row is still at that version; the movements it added are written beside it.
 */
export class PostgresHostDebts implements IHostDebtRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payouts', HOST_DEBTS_SCHEMA);
  }

  async findByHost(hostId: string, currency: string): Promise<HostDebt | null> {
    const row = await this.database.get<HostDebtRow>(
      'SELECT id, host_id, currency, version FROM host_debts WHERE host_id = ? AND currency = ?',
      hostId,
      currency,
    );
    if (!row) return null;
    const movements = await this.database.all<MovementRow>(
      'SELECT id, kind, amount, booking_id, refund_id, payout_id, at FROM host_debt_movements WHERE debt_id = ? ORDER BY seq ASC',
      row.id,
    );
    return HostDebt.fromSnapshot({
      id: row.id,
      hostId: row.host_id,
      currency: row.currency,
      movements: movements.map(toMovement),
      version: row.version,
    });
  }

  async save(debt: HostDebt): Promise<IResult<undefined>> {
    const s = debt.toSnapshot();
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              `INSERT INTO host_debts (id, host_id, currency, owed, version) VALUES (?, ?, ?, ?, 1)
               ON CONFLICT (host_id, currency) DO NOTHING`,
              s.id,
              s.hostId,
              s.currency,
              debt.owed,
            )
          : await this.database.run(
              'UPDATE host_debts SET owed = ?, version = ? WHERE id = ? AND version = ?',
              debt.owed,
              s.version + 1,
              s.id,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'What the host owes changed since it was read', {
            hostId: s.hostId,
            currency: s.currency,
          }),
        );
      }
      for (const movement of s.movements) {
        await this.database.run(
          `INSERT INTO host_debt_movements (id, debt_id, kind, amount, booking_id, refund_id, payout_id, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
          movement.id,
          s.id,
          movement.kind,
          movement.amount,
          movement.bookingId,
          movement.refundId,
          movement.payoutId,
          movement.at,
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toMovement(row: MovementRow): HostDebtMovement {
  return {
    id: row.id,
    kind: row.kind,
    amount: row.amount,
    bookingId: row.booking_id,
    refundId: row.refund_id,
    payoutId: row.payout_id,
    at: row.at,
  };
}
