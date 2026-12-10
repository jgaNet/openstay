import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { MonthlyDonationSnapshot, MonthlyDonationStatus } from '@Contexts/Sustainability/Domain/MonthlyDonation/DTOs';
import { MonthlyDonation } from '@Contexts/Sustainability/Domain/MonthlyDonation/MonthlyDonation';
import { IMonthlyDonationRepository } from '@Contexts/Sustainability/Domain/MonthlyDonation/Ports/IMonthlyDonationRepository';

import { SUSTAINABILITY_SCHEMA } from './SustainabilitySchema';

/** One monthly donation row, as the database keeps it. */
export type MonthlyDonationRow = {
  id: string;
  account_id: string;
  amount: number;
  is_public: number;
  name: string | null;
  status: MonthlyDonationStatus;
  charges_json: string;
  created_at: string;
  ended_at: string | null;
  version: number;
};

/** A row as the monthly donation it was saved as, with its version. */
export function monthlyDonationSnapshotOf(row: MonthlyDonationRow): MonthlyDonationSnapshot {
  return {
    id: row.id,
    version: row.version,
    accountId: row.account_id,
    amount: row.amount,
    public: row.is_public === 1,
    name: row.name,
    status: row.status,
    charges: JSON.parse(row.charges_json) as string[],
    createdAt: row.created_at,
    endedAt: row.ended_at,
  };
}

/** The monthly donations in the database, read as the aggregates they make and saved at the version they were read at (ADR 139). */
export class PostgresMonthlyDonations implements IMonthlyDonationRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('sustainability', SUSTAINABILITY_SCHEMA);
  }

  async findById(id: string): Promise<MonthlyDonation | null> {
    const row = await this.database.get<MonthlyDonationRow>('SELECT * FROM monthly_donations WHERE id = ?', id);
    return row ? MonthlyDonation.fromSnapshot(monthlyDonationSnapshotOf(row)) : null;
  }

  async save(monthly: MonthlyDonation): Promise<IResult<undefined>> {
    const s = monthly.toSnapshot();
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO monthly_donations
               (id, account_id, amount, is_public, name, status, charges_json, created_at, ended_at, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            s.id,
            s.accountId,
            s.amount,
            s.public ? 1 : 0,
            s.name,
            s.status,
            JSON.stringify(s.charges),
            s.createdAt,
            s.endedAt,
          )
        : await this.database.run(
            `UPDATE monthly_donations SET amount = ?, status = ?, charges_json = ?, ended_at = ?, version = ?
             WHERE id = ? AND version = ?`,
            s.amount,
            s.status,
            JSON.stringify(s.charges),
            s.endedAt,
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Sustainability', 'The monthly donation changed since it was read', {
          monthlyDonationId: s.id,
        }),
      );
    }
    return Result.ok(undefined);
  }
}
