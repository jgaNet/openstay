import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { CityName } from '@Contexts/Regulations/Domain/CityRules/CityName';
import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';
import { CityRegistrationRule } from '@Contexts/Regulations/Domain/CityRules/ReadModels';

import { REGULATIONS_SCHEMA } from './RegulationsSchema';

/** The city rules read from the database. A city with no row reads the rule that needs nothing: `{ required: false, pattern: null }`. */
export class PostgresCityRuleQueries implements ICityRuleQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('regulations', REGULATIONS_SCHEMA);
  }

  async registrationOf(city: string): Promise<CityRegistrationRule> {
    const row = await this.database.get<{ required: number; pattern: string | null }>(
      'SELECT required, pattern FROM city_rules WHERE city = ?',
      CityName.normalise(city),
    );
    if (!row) return { required: false, pattern: null };
    return { required: row.required === 1, pattern: row.pattern };
  }
}
