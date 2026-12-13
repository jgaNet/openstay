import { PAYMENTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresPayments';
import { PAYOUTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresPayouts';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ProviderLine } from '@Contexts/Payments/Domain/PaymentCosts/PaymentCostsReadModels';
import { IPaymentCostsQueries } from '@Contexts/Payments/Domain/PaymentCosts/Ports/IPaymentCostsQueries';
import { PROVIDER_FEES_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresProviderFees';
import { DIRECT_PAYMENTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresDirectPayments';

type ProviderRow = {
  kind: ProviderLine['kind'];
  payments: string | number;
  amount: string | number;
  fees: string | number;
  by_traveller: string | number;
};

/**
 * A month's payment costs, read from the two ledgers of Port Ouvert's moments: the payments through the provider that succeeded, by kind
 * (features 82 and 83), and the bookings declared paid directly (feature 83). Lines written before feature 83 have no kind and are left out.
 */
export class PostgresPaymentCostsQueries implements IPaymentCostsQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', PROVIDER_FEES_SCHEMA);
    database.declare('payments', DIRECT_PAYMENTS_SCHEMA);
    // The currency of a line is its payment's or its payout's (ADR 86).
    database.declare('payments', PAYMENTS_SCHEMA);
    database.declare('payouts', PAYOUTS_SCHEMA);
  }

  async providerLinesBetween(from: string, to: string, currency: string): Promise<ProviderLine[]> {
    const rows = await this.database.all<ProviderRow>(
      `SELECT kind, COUNT(*) AS payments, COALESCE(SUM(took), 0) AS amount, COALESCE(SUM(amount), 0) AS fees,
              COALESCE(SUM(CASE WHEN kind = 'booking' AND card_fee > 0 THEN amount ELSE 0 END), 0) AS by_traveller
         FROM provider_fees
        WHERE kind IS NOT NULL AND at >= ? AND at < ? AND currency = ?
        GROUP BY kind`,
      from,
      to,
      currency,
    );
    return rows.map(row => ({
      kind: row.kind,
      payments: Number(row.payments),
      amount: Number(row.amount),
      fees: Number(row.fees),
      feesBorneByTraveller: Number(row.by_traveller),
    }));
  }

  async directBetween(from: string, to: string, currency: string): Promise<{ payments: number; amount: number }> {
    const row = await this.database.get<{ payments: string | number; amount: string | number }>(
      `SELECT COUNT(*) AS payments, COALESCE(SUM(d.amount), 0) AS amount FROM direct_payments d
        WHERE d.at >= ? AND d.at < ?
          AND COALESCE((SELECT p.currency FROM payments p WHERE p.booking_id = d.booking_id LIMIT 1), 'EUR') = ?`,
      from,
      to,
      currency,
    );
    return row ? { payments: Number(row.payments), amount: Number(row.amount) } : { payments: 0, amount: 0 };
  }
}
