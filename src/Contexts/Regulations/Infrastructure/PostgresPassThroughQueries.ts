import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IPassThroughQueries } from '@Contexts/Regulations/Domain/PassThroughCountries/Ports/IPassThroughQueries';

import { PASS_THROUGH_SCHEMA } from './PassThroughSchema';

/** The pass-through countries read from the database, in alphabetical order; `[]` until an administrator sets them. */
export class PostgresPassThroughQueries implements IPassThroughQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('regulations', PASS_THROUGH_SCHEMA);
  }

  async countries(): Promise<string[]> {
    const row = await this.database.get<{ countries: string }>(
      'SELECT countries FROM pass_through_countries WHERE singleton = 1',
    );
    if (!row || row.countries === '') return [];
    return row.countries.split(',');
  }
}
