import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { CityTouristTax } from '@Contexts/Payments/Domain/TouristTax/TouristTaxReadModels';
import { ITouristTaxQueries } from '@Contexts/Payments/Domain/TouristTax/Ports/ITouristTaxQueries';
import { TouristTaxMonth } from '@Contexts/Payments/Domain/TouristTax/TouristTaxMonth';

import { TOURIST_TAX_SCHEMA } from './PostgresTouristTaxLedger';

/** A host's tourist tax per city, summed from the ledger's rows (ADR 42). The cities sort without regard to case, then by name. */
export class PostgresTouristTaxQueries implements ITouristTaxQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', TOURIST_TAX_SCHEMA);
  }

  async collectedByCity(hostId: string, month: TouristTaxMonth): Promise<CityTouristTax[]> {
    const rows = await this.database.all<{ city: string; collected: number }>(
      `SELECT city, SUM(tax - refunded) AS collected
         FROM tourist_tax_collected
        WHERE host_id = ? AND check_in >= ? AND check_in < ?
        GROUP BY city
       HAVING SUM(tax - refunded) > 0
        ORDER BY lower(city) COLLATE "C" ASC, city COLLATE "C" ASC`,
      hostId,
      month.from,
      month.to,
    );
    return rows.map(row => ({ city: row.city, collected: row.collected }));
  }
}
