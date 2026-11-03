import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { CityTouristTax } from '@Contexts/Payments/Domain/TouristTax/TouristTaxReadModels';
import { ITouristTaxQueries } from '@Contexts/Payments/Domain/TouristTax/Ports/ITouristTaxQueries';
import { TouristTaxMonth } from '@Contexts/Payments/Domain/TouristTax/TouristTaxMonth';

import { TOURIST_TAX_SCHEMA } from './SqliteTouristTaxLedger';

/** A host's tourist tax per city, summed from the ledger's rows (ADR 42). The cities sort without regard to case, then by name. */
export class SqliteTouristTaxQueries implements ITouristTaxQueries {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(TOURIST_TAX_SCHEMA);
  }

  async collectedByCity(hostId: string, month: TouristTaxMonth): Promise<CityTouristTax[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT city, SUM(tax - refunded) AS collected
           FROM tourist_tax_collected
          WHERE host_id = ? AND check_in >= ? AND check_in < ?
          GROUP BY city
         HAVING SUM(tax - refunded) > 0
          ORDER BY city COLLATE NOCASE ASC, city ASC`,
      )
      .all(hostId, month.from, month.to) as { city: string; collected: number }[];
    return rows.map(row => ({ city: row.city, collected: row.collected }));
  }
}
