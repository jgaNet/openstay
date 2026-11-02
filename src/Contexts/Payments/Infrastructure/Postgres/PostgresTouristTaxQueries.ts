import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ITouristTaxQueries } from '@Contexts/Payments/Application/Ports/ITouristTaxQueries';
import { CityTouristTaxView } from '@Contexts/Payments/Application/ReadModel/TouristTaxView';

type Row = { city: string; collected: number };

/** What Payments reads of the tourist tax, from the reader connection: committed lines only. */
export class PostgresTouristTaxQueries implements ITouristTaxQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async collectedOf(hostId: string, { from, to }: { from: string; to: string }): Promise<CityTouristTaxView[]> {
    const rows = (await this.db.reader.all(
      `SELECT city, SUM(amount) AS collected FROM tourist_tax_lines
         WHERE host_id = ? AND check_in >= ? AND check_in < ?
         GROUP BY city HAVING SUM(amount) > 0
         ORDER BY lower(city) ASC, city ASC`,
      hostId,
      from,
      to,
    )) as Row[];
    return rows.map(row => ({ city: row.city, collected: Number(row.collected) }));
  }
}
