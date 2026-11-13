import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { CityName } from '@Contexts/Regulations/Domain/CityRules/CityName';
import { CityRules, CityRulesSnapshot } from '@Contexts/Regulations/Domain/CityRules/CityRules';
import { ICityRulesRepository } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRulesRepository';

import { REGULATIONS_SCHEMA } from './RegulationsSchema';
import { TOURIST_TAX_COLUMNS, TouristTaxRow, touristTaxColumns, touristTaxOfRow } from './TouristTaxColumns';

type CityRuleRow = TouristTaxRow & {
  id: string;
  city: string;
  required: number;
  pattern: string | null;
  version: number;
};

/**
 * The city rules in the database, read as the aggregates they make and saved at the version they were read at (CONC-OPTIMISTIC). A
 * first save inserts the row; a later one is an UPDATE that holds only if the stored version is still the one read, so a second writer
 * of the same city is refused with a ConcurrencyConflict and re-decides from the first writer's rules.
 */
export class PostgresCityRules implements ICityRulesRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('regulations', REGULATIONS_SCHEMA);
  }

  async findByCity(city: string): Promise<CityRules | undefined> {
    const row = await this.database.get<CityRuleRow>(
      `SELECT id, city, required, pattern, version, ${TOURIST_TAX_COLUMNS} FROM city_rules WHERE city = ?`,
      CityName.normalise(city),
    );
    return row ? CityRules.fromSnapshot(this.#toSnapshot(row)) : undefined;
  }

  async save(rules: CityRules): Promise<IResult<undefined>> {
    const s = rules.toSnapshot();
    const tax = touristTaxColumns(s.touristTax);
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              `INSERT INTO city_rules (id, city, required, pattern, version, ${TOURIST_TAX_COLUMNS}) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?) ON CONFLICT (city) DO NOTHING`,
              s.id,
              s.city,
              s.required ? 1 : 0,
              s.pattern,
              ...tax,
            )
          : await this.database.run(
              'UPDATE city_rules SET required = ?, pattern = ?, tourist_tax_kind = ?, tourist_tax_amount = ?, tourist_tax_percent = ?, tourist_tax_cap = ?, children_under = ?, version = ? WHERE id = ? AND version = ?',
              s.required ? 1 : 0,
              s.pattern,
              ...tax,
              s.version + 1,
              s.id,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Regulations', 'The rules of the city changed since they were read', {
            city: s.city,
          }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  #toSnapshot(row: CityRuleRow): CityRulesSnapshot {
    return {
      id: row.id,
      version: row.version,
      city: row.city,
      required: row.required === 1,
      pattern: row.pattern,
      touristTax: touristTaxOfRow(row),
    };
  }
}
