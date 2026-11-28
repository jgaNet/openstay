import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { DonationPayment, DonationPaymentSnapshot } from '@Contexts/Payments/Domain/DonationPayment/DonationPayment';
import { DonationPaymentStatus } from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentReadModels';
import { IDonationPaymentRepository } from '@Contexts/Payments/Domain/DonationPayment/Ports/IDonationPaymentRepository';

/**
 * One row a donation's payment. `donation_id` is unique: a donation has one payment, and storage refuses a second one as well. The
 * provider's payment id is unique where there is one, and a webhook finds the payment by it (feature 80). These rows are never a
 * booking's: they live apart from `payments`, which is the booking's money.
 */
export const DONATION_PAYMENTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS donation_payments (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    donation_id TEXT NOT NULL UNIQUE,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    provider_payment_id TEXT UNIQUE,
    pay_url TEXT,
    fee INTEGER NOT NULL DEFAULT 0,
    failure_reason TEXT,
    version INTEGER NOT NULL
  );
`;

type DonationPaymentRow = {
  id: string;
  donation_id: string;
  amount: number;
  status: DonationPaymentStatus;
  provider_payment_id: string | null;
  pay_url: string | null;
  fee: number;
  failure_reason: string | null;
  version: number;
};

/**
 * The donations' payments in the database. A new one is written at version 0 and stored at 1; each change after that is stored at the
 * version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class PostgresDonationPayments implements IDonationPaymentRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', DONATION_PAYMENTS_SCHEMA);
  }

  async findByDonation(donationId: string): Promise<DonationPayment | null> {
    const row = await this.database.get<DonationPaymentRow>(
      'SELECT * FROM donation_payments WHERE donation_id = ?',
      donationId,
    );
    return row ? hydrate(row) : null;
  }

  async findByProviderPaymentId(providerPaymentId: string): Promise<DonationPayment | null> {
    const row = await this.database.get<DonationPaymentRow>(
      'SELECT * FROM donation_payments WHERE provider_payment_id = ?',
      providerPaymentId,
    );
    return row ? hydrate(row) : null;
  }

  async save(payment: DonationPayment): Promise<IResult<undefined>> {
    const s: DonationPaymentSnapshot = payment.toSnapshot();
    try {
      if (payment.version === 0) {
        await this.database.run(
          'INSERT INTO donation_payments (id, donation_id, amount, status, provider_payment_id, pay_url, fee, failure_reason, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)',
          s.id,
          s.donationId,
          s.amount,
          s.status,
          s.providerPaymentId,
          s.payUrl,
          s.fee,
          s.failureReason,
        );
        return Result.ok();
      }

      const changes = await this.database.run(
        `UPDATE donation_payments
            SET status = ?, provider_payment_id = ?, pay_url = ?, fee = ?, failure_reason = ?, version = ?
          WHERE id = ? AND version = ?`,
        s.status,
        s.providerPaymentId,
        s.payUrl,
        s.fee,
        s.failureReason,
        payment.version + 1,
        s.id,
        payment.version,
      );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'A donation payment changed under this write', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function hydrate(row: DonationPaymentRow): DonationPayment {
  return DonationPayment.fromSnapshot({
    id: row.id,
    donationId: row.donation_id,
    amount: row.amount,
    status: row.status,
    providerPaymentId: row.provider_payment_id,
    payUrl: row.pay_url,
    fee: row.fee,
    failureReason: row.failure_reason,
    version: row.version,
  });
}
