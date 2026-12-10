import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { DonationSnapshot, DonationStatus } from '@Contexts/Sustainability/Domain/Donation/DTOs';
import { Donation } from '@Contexts/Sustainability/Domain/Donation/Donation';
import { IDonationRepository } from '@Contexts/Sustainability/Domain/Donation/Ports/IDonationRepository';

import { SUSTAINABILITY_SCHEMA } from './SustainabilitySchema';

/** One donation row, as the database keeps it. */
export type DonationRow = {
  id: string;
  account_id: string;
  amount: number;
  booking_id: string | null;
  is_public: number;
  name: string | null;
  status: DonationStatus;
  fee: number;
  created_at: string;
  paid_at: string | null;
  monthly_donation_id: string | null;
  version: number;
};

/** A row as the donation it was saved as, with its version. */
export function donationSnapshotOf(row: DonationRow): DonationSnapshot {
  return {
    id: row.id,
    version: row.version,
    accountId: row.account_id,
    amount: row.amount,
    bookingId: row.booking_id,
    public: row.is_public === 1,
    name: row.name,
    status: row.status,
    fee: row.fee,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    monthlyDonationId: row.monthly_donation_id,
  };
}

/** The donations in the database, read as the aggregates they make and saved at the version they were read at (ADR 77). */
export class PostgresDonations implements IDonationRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('sustainability', SUSTAINABILITY_SCHEMA);
  }

  async findById(id: string): Promise<Donation | null> {
    const row = await this.database.get<DonationRow>('SELECT * FROM donations WHERE id = ?', id);
    return row ? Donation.fromSnapshot(donationSnapshotOf(row)) : null;
  }

  async save(donation: Donation): Promise<IResult<undefined>> {
    const s = donation.toSnapshot();
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO donations
               (id, account_id, amount, booking_id, is_public, name, status, fee, created_at, paid_at, monthly_donation_id, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            s.id,
            s.accountId,
            s.amount,
            s.bookingId,
            s.public ? 1 : 0,
            s.name,
            s.status,
            s.fee,
            s.createdAt,
            s.paidAt,
            s.monthlyDonationId,
          )
        : await this.database.run(
            'UPDATE donations SET status = ?, fee = ?, paid_at = ?, version = ? WHERE id = ? AND version = ?',
            s.status,
            s.fee,
            s.paidAt,
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Sustainability', 'The donation changed since it was read', {
          donationId: s.id,
        }),
      );
    }
    return Result.ok(undefined);
  }
}
