import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  PassThroughCountries,
  PassThroughCountriesSnapshot,
} from '@Contexts/Regulations/Domain/PassThroughCountries/PassThroughCountries';
import { IPassThroughCountriesRepository } from '@Contexts/Regulations/Domain/PassThroughCountries/Ports/IPassThroughCountriesRepository';

import { PASS_THROUGH_SCHEMA } from './PassThroughSchema';

type PassThroughRow = { id: string; version: number; countries: string };

/**
 * The pass-through countries in the database, read as the aggregate they make and saved at the version they were read at
 * (CONC-OPTIMISTIC). The first save inserts the row; a later one updates it only while the stored version is still the one read, so a
 * second writer is refused with a ConcurrencyConflict and re-decides from the first writer's list.
 */
export class PostgresPassThroughCountries implements IPassThroughCountriesRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('regulations', PASS_THROUGH_SCHEMA);
  }

  async current(): Promise<PassThroughCountries | undefined> {
    const row = await this.database.get<PassThroughRow>(
      'SELECT id, version, countries FROM pass_through_countries WHERE singleton = 1',
    );
    return row ? PassThroughCountries.fromSnapshot(this.#toSnapshot(row)) : undefined;
  }

  async save(list: PassThroughCountries): Promise<IResult<undefined>> {
    const s = list.toSnapshot();
    const countries = s.countries.join(',');
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              'INSERT INTO pass_through_countries (singleton, id, version, countries) VALUES (1, ?, 1, ?) ON CONFLICT (singleton) DO NOTHING',
              s.id,
              countries,
            )
          : await this.database.run(
              'UPDATE pass_through_countries SET countries = ?, version = ? WHERE singleton = 1 AND version = ?',
              countries,
              s.version + 1,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException(
            'Regulations',
            'The pass-through countries changed since they were read',
            {},
          ),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  #toSnapshot(row: PassThroughRow): PassThroughCountriesSnapshot {
    return { id: row.id, version: row.version, countries: row.countries === '' ? [] : row.countries.split(',') };
  }
}
