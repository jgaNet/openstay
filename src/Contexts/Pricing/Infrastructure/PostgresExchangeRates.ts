import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ExchangeRates, ExchangeRatesSnapshot } from '@Contexts/Pricing/Domain/ExchangeRates/ExchangeRates';
import { IExchangeRatesRepository } from '@Contexts/Pricing/Domain/ExchangeRates/Ports/IExchangeRatesRepository';

import { EXCHANGE_RATES_SCHEMA } from './ExchangeRatesSchema';

type ExchangeRatesRow = { id: string; version: number; chf: number | null; gbp: number | null; jpy: number | null };

/**
 * The exchange rates in the database, read as the aggregate they make and saved at the version they were read at (CONC-OPTIMISTIC). The
 * first save inserts the row; a later one updates it only while the stored version is still the one read, so a second writer is refused
 * with a ConcurrencyConflict and re-decides from the first writer's rates.
 */
export class PostgresExchangeRates implements IExchangeRatesRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('pricing', EXCHANGE_RATES_SCHEMA);
  }

  async current(): Promise<ExchangeRates | undefined> {
    const row = await this.database.get<ExchangeRatesRow>(
      'SELECT id, version, chf, gbp, jpy FROM exchange_rates WHERE singleton = 1',
    );
    return row ? ExchangeRates.fromSnapshot(this.#toSnapshot(row)) : undefined;
  }

  async save(rates: ExchangeRates): Promise<IResult<undefined>> {
    const s = rates.toSnapshot();
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              'INSERT INTO exchange_rates (singleton, id, version, chf, gbp, jpy) VALUES (1, ?, 1, ?, ?, ?) ON CONFLICT (singleton) DO NOTHING',
              s.id,
              s.rates.CHF ?? null,
              s.rates.GBP ?? null,
              s.rates.JPY ?? null,
            )
          : await this.database.run(
              'UPDATE exchange_rates SET chf = ?, gbp = ?, jpy = ?, version = ? WHERE singleton = 1 AND version = ?',
              s.rates.CHF ?? null,
              s.rates.GBP ?? null,
              s.rates.JPY ?? null,
              s.version + 1,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Pricing', 'The exchange rates changed since they were read', {}),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  #toSnapshot(row: ExchangeRatesRow): ExchangeRatesSnapshot {
    const rates: ExchangeRatesSnapshot['rates'] = {};
    if (row.chf !== null) rates.CHF = row.chf;
    if (row.gbp !== null) rates.GBP = row.gbp;
    if (row.jpy !== null) rates.JPY = row.jpy;
    return { id: row.id, version: row.version, rates };
  }
}
