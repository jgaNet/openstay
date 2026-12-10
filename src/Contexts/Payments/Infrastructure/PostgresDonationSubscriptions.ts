import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  DonationSubscription,
  DonationSubscriptionSnapshot,
} from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscription';
import { DonationSubscriptionStatus } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscriptionReadModels';
import { IDonationSubscriptionRepository } from '@Contexts/Payments/Domain/DonationSubscription/Ports/IDonationSubscriptionRepository';

/**
 * One row a monthly donation's subscription (ADR 139). `monthly_donation_id` is unique: a pledge has one subscription, and storage
 * refuses a second one as well. The charges taken are kept as a JSON array, so a charge counts once. These rows are never a booking's.
 */
export const DONATION_SUBSCRIPTIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS donation_subscriptions (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    monthly_donation_id TEXT NOT NULL UNIQUE,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    provider_id TEXT,
    provider_subscription_id TEXT,
    pay_url TEXT,
    charges_json TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS donation_subscriptions_by_provider ON donation_subscriptions (provider_subscription_id);
`;

export type DonationSubscriptionRow = {
  id: string;
  monthly_donation_id: string;
  amount: number;
  status: DonationSubscriptionStatus;
  provider_id: string | null;
  provider_subscription_id: string | null;
  pay_url: string | null;
  charges_json: string;
  version: number;
};

function snapshotOf(row: DonationSubscriptionRow): DonationSubscriptionSnapshot {
  return {
    id: row.id,
    monthlyDonationId: row.monthly_donation_id,
    amount: row.amount,
    status: row.status,
    providerId: row.provider_id,
    providerSubscriptionId: row.provider_subscription_id,
    payUrl: row.pay_url,
    charges: JSON.parse(row.charges_json) as string[],
    version: row.version,
  };
}

/**
 * The monthly donations' subscriptions in the database. A new one is written at version 0 and stored at 1; each change after that is
 * stored at the version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class PostgresDonationSubscriptions implements IDonationSubscriptionRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', DONATION_SUBSCRIPTIONS_SCHEMA);
  }

  async findByMonthlyDonation(monthlyDonationId: string): Promise<DonationSubscription | null> {
    const row = await this.database.get<DonationSubscriptionRow>(
      'SELECT * FROM donation_subscriptions WHERE monthly_donation_id = ?',
      monthlyDonationId,
    );
    return row ? DonationSubscription.fromSnapshot(snapshotOf(row)) : null;
  }

  async findByProviderId(providerId: string): Promise<DonationSubscription | null> {
    const row = await this.database.get<DonationSubscriptionRow>(
      'SELECT * FROM donation_subscriptions WHERE provider_subscription_id = ? OR provider_id = ? ORDER BY seq LIMIT 1',
      providerId,
      providerId,
    );
    return row ? DonationSubscription.fromSnapshot(snapshotOf(row)) : null;
  }

  async save(subscription: DonationSubscription): Promise<IResult<undefined>> {
    const s = subscription.toSnapshot();
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              `INSERT INTO donation_subscriptions
                 (id, monthly_donation_id, amount, status, provider_id, provider_subscription_id, pay_url, charges_json, version)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
              s.id,
              s.monthlyDonationId,
              s.amount,
              s.status,
              s.providerId,
              s.providerSubscriptionId,
              s.payUrl,
              JSON.stringify(s.charges),
            )
          : await this.database.run(
              `UPDATE donation_subscriptions
               SET amount = ?, status = ?, provider_id = ?, provider_subscription_id = ?, pay_url = ?, charges_json = ?, version = ?
               WHERE id = ? AND version = ?`,
              s.amount,
              s.status,
              s.providerId,
              s.providerSubscriptionId,
              s.payUrl,
              JSON.stringify(s.charges),
              s.version + 1,
              s.id,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'The donation subscription changed since it was read', {
            monthlyDonationId: s.monthlyDonationId,
          }),
        );
      }
      return Result.ok(undefined);
    } catch (error) {
      return Result.fail(error);
    }
  }
}
