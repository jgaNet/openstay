import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { CityName } from '@Contexts/Regulations/Domain/CityRules/CityName';
import { CityRules, CityRulesSnapshot } from '@Contexts/Regulations/Domain/CityRules/CityRules';
import { ICityRulesRepository } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRulesRepository';

import { REGULATIONS_MIGRATIONS, REGULATIONS_SCHEMA } from './RegulationsSchema';
import {
  datedTouristTaxRuleOfRow,
  TOURIST_TAX_RULE_COLUMNS,
  TouristTaxRuleRow,
  touristTaxRuleColumns,
} from './TouristTaxColumns';

type CityRuleRow = {
  id: string;
  city: string;
  required: number;
  pattern: string | null;
  night_cap: number | null;
  version: number;
};

/**
 * The city rules in the database, read as the aggregates they make and saved at the version they were read at (CONC-OPTIMISTIC). The city's
 * row holds the registration rule and the version; its tourist tax rules are one row per day they start on (feature 92, ADR 91), written in
 * the same transaction. A first save inserts the city's row; a later one is an UPDATE that holds only if the stored version is still the one
 * read, so a second writer of the same city is refused with a ConcurrencyConflict and re-decides from the first writer's rules.
 */
export class PostgresCityRules implements ICityRulesRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('regulations', REGULATIONS_SCHEMA);
    for (const [id, sql] of REGULATIONS_MIGRATIONS) database.migration(id, 'regulations', sql);
  }

  async findByCity(city: string): Promise<CityRules | undefined> {
    const normal = CityName.normalise(city);
    const row = await this.database.get<CityRuleRow>(
      'SELECT id, city, required, pattern, night_cap, version FROM city_rules WHERE city = ?',
      normal,
    );
    if (!row) return undefined;
    const rules = await this.database.all<TouristTaxRuleRow>(
      `SELECT ${TOURIST_TAX_RULE_COLUMNS} FROM city_tourist_tax_rules WHERE city = ? ORDER BY from_date`,
      normal,
    );
    return CityRules.fromSnapshot(this.#toSnapshot(row, rules.map(datedTouristTaxRuleOfRow)));
  }

  async save(rules: CityRules): Promise<IResult<undefined>> {
    const s = rules.toSnapshot();
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              'INSERT INTO city_rules (id, city, required, pattern, night_cap, version) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT (city) DO NOTHING',
              s.id,
              s.city,
              s.required ? 1 : 0,
              s.pattern,
              s.nightCap,
            )
          : await this.database.run(
              'UPDATE city_rules SET required = ?, pattern = ?, night_cap = ?, version = ? WHERE id = ? AND version = ?',
              s.required ? 1 : 0,
              s.pattern,
              s.nightCap,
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
      for (const rule of s.touristTaxes) {
        await this.database.run(
          `INSERT INTO city_tourist_tax_rules (city, ${TOURIST_TAX_RULE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (city, from_date) DO UPDATE SET kind = EXCLUDED.kind, amount = EXCLUDED.amount, percent = EXCLUDED.percent,
             cap_per_guest_night = EXCLUDED.cap_per_guest_night, children_under = EXCLUDED.children_under`,
          s.city,
          ...touristTaxRuleColumns(rule),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  #toSnapshot(row: CityRuleRow, touristTaxes: CityRulesSnapshot['touristTaxes']): CityRulesSnapshot {
    return {
      id: row.id,
      version: row.version,
      city: row.city,
      required: row.required === 1,
      pattern: row.pattern,
      touristTaxes,
      nightCap: row.night_cap ?? null,
    };
  }
}
