import { PAYMENTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresPayments';
import { PAYOUTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresPayouts';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { CityTouristTax } from '@Contexts/Payments/Domain/TouristTax/TouristTaxReadModels';
import { ITouristTaxQueries } from '@Contexts/Payments/Domain/TouristTax/Ports/ITouristTaxQueries';
import { TouristTaxMonth } from '@Contexts/Payments/Domain/TouristTax/TouristTaxMonth';

import { TOURIST_TAX_SCHEMA } from './PostgresTouristTaxLedger';

/** A host's tourist tax per city and currency, summed from the ledger's rows (ADR 42). The cities sort without regard to case, then by name. */
export class PostgresTouristTaxQueries implements ITouristTaxQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', TOURIST_TAX_SCHEMA);
    // The currency of a line is its payment's or its payout's (ADR 86).
    database.declare('payments', PAYMENTS_SCHEMA);
    database.declare('payouts', PAYOUTS_SCHEMA);
  }

  async collectedByCity(hostId: string, month: TouristTaxMonth): Promise<CityTouristTax[]> {
    // One line per city and currency: two currencies are never added (ADR 86). The cities first, then the currencies by code.
    const rows = await this.database.all<{ city: string; currency: string; collected: number }>(
      `SELECT t.city, COALESCE(p.currency, 'EUR') AS currency, SUM(t.tax - t.refunded) AS collected
         FROM tourist_tax_collected t LEFT JOIN payments p ON p.id = t.payment_id
        WHERE t.host_id = ? AND t.check_in >= ? AND t.check_in < ?
        GROUP BY t.city, COALESCE(p.currency, 'EUR')
       HAVING SUM(t.tax - t.refunded) > 0
        ORDER BY lower(t.city) COLLATE "C" ASC, t.city COLLATE "C" ASC, COALESCE(p.currency, 'EUR') COLLATE "C" ASC`,
      hostId,
      month.from,
      month.to,
    );
    return rows.map(row => ({ city: row.city, currency: row.currency, collected: row.collected }));
  }
}
