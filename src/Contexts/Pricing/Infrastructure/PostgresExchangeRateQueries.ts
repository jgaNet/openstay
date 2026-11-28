import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IExchangeRateQueries } from '@Contexts/Pricing/Domain/ExchangeRates/Ports/IExchangeRateQueries';
import { ExchangeRateTable } from '@SharedKernel/Domain/ExchangeRate';

import { EXCHANGE_RATES_SCHEMA } from './ExchangeRatesSchema';

type ExchangeRatesRow = { chf: number | null; gbp: number | null; jpy: number | null };

/** The exchange rates read from the database. Until they are set the table is empty, and the rates are `{}`. */
export class PostgresExchangeRateQueries implements IExchangeRateQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('pricing', EXCHANGE_RATES_SCHEMA);
  }

  async rates(): Promise<ExchangeRateTable> {
    const row = await this.database.get<ExchangeRatesRow>(
      'SELECT chf, gbp, jpy FROM exchange_rates WHERE singleton = 1',
    );
    const rates: ExchangeRateTable = {};
    if (row?.chf != null) rates.CHF = row.chf;
    if (row?.gbp != null) rates.GBP = row.gbp;
    if (row?.jpy != null) rates.JPY = row.jpy;
    return rates;
  }
}
