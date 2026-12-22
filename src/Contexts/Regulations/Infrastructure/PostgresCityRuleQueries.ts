import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { CityName } from '@Contexts/Regulations/Domain/CityRules/CityName';
import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';
import {
  CityRegistrationRule,
  CityTouristTaxRule,
  DatedCityTouristTaxRule,
} from '@Contexts/Regulations/Domain/CityRules/ReadModels';

import { REGULATIONS_MIGRATIONS, REGULATIONS_SCHEMA } from './RegulationsSchema';
import {
  datedTouristTaxRuleOfRow,
  TOURIST_TAX_RULE_COLUMNS,
  TouristTaxRuleRow,
  touristTaxRuleOfRow,
} from './TouristTaxColumns';

/** The city rules read from the database. A city with no row reads the rule that needs nothing: `{ required: false, pattern: null }`. */
export class PostgresCityRuleQueries implements ICityRuleQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('regulations', REGULATIONS_SCHEMA);
    for (const [id, sql] of REGULATIONS_MIGRATIONS) database.migration(id, 'regulations', sql);
  }

  async registrationOf(city: string): Promise<CityRegistrationRule> {
    const row = await this.database.get<{ required: number; pattern: string | null }>(
      'SELECT required, pattern FROM city_rules WHERE city = ?',
      CityName.normalise(city),
    );
    if (!row) return { required: false, pattern: null };
    return { required: row.required === 1, pattern: row.pattern };
  }

  async touristTaxRulesOf(city: string): Promise<DatedCityTouristTaxRule[]> {
    const rows = await this.database.all<TouristTaxRuleRow>(
      `SELECT ${TOURIST_TAX_RULE_COLUMNS} FROM city_tourist_tax_rules WHERE city = ? ORDER BY from_date`,
      CityName.normalise(city),
    );
    return rows.map(datedTouristTaxRuleOfRow);
  }

  async nightCapOf(city: string): Promise<number | null> {
    const row = await this.database.get<{ night_cap: number | null }>(
      'SELECT night_cap FROM city_rules WHERE city = ?',
      CityName.normalise(city),
    );
    return row?.night_cap ?? null;
  }

  async touristTaxOn(city: string, day: string): Promise<CityTouristTaxRule | null> {
    const row = await this.database.get<TouristTaxRuleRow>(
      `SELECT ${TOURIST_TAX_RULE_COLUMNS} FROM city_tourist_tax_rules WHERE city = ? AND from_date <= ? ORDER BY from_date DESC LIMIT 1`,
      CityName.normalise(city),
      day,
    );
    return row ? touristTaxRuleOfRow(row) : null;
  }
}
