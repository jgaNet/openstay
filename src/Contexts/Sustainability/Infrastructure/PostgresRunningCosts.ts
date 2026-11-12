import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IRunningCostsRepository } from '@Contexts/Sustainability/Domain/Transparency/Ports/IRunningCostsRepository';
import { RunningCosts, RunningCostsSnapshot } from '@Contexts/Sustainability/Domain/Transparency/RunningCosts';

import { SUSTAINABILITY_SCHEMA } from './SustainabilitySchema';

type RunningCostsRow = { id: string; month: string; amount: number; version: number };

/**
 * The running costs of each month in the database, read as the aggregates they make and saved at the version they were read at
 * (CONC-OPTIMISTIC). A first save inserts the month's row; a later one is an UPDATE that holds only if the stored version is still the one
 * read, so a second writer of the same month is refused with a ConcurrencyConflict and re-decides from the first writer's amount.
 */
export class PostgresRunningCosts implements IRunningCostsRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('sustainability', SUSTAINABILITY_SCHEMA);
  }

  async findByMonth(month: string): Promise<RunningCosts | undefined> {
    const row = await this.database.get<RunningCostsRow>(
      'SELECT id, month, amount, version FROM running_costs WHERE month = ?',
      month,
    );
    return row ? RunningCosts.fromSnapshot(toSnapshot(row)) : undefined;
  }

  async save(costs: RunningCosts): Promise<IResult<undefined>> {
    const s = costs.toSnapshot();
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              'INSERT INTO running_costs (id, month, amount, version) VALUES (?, ?, ?, 1) ON CONFLICT (month) DO NOTHING',
              s.id,
              s.month,
              s.amount,
            )
          : await this.database.run(
              'UPDATE running_costs SET amount = ?, version = ? WHERE id = ? AND version = ?',
              s.amount,
              s.version + 1,
              s.id,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException(
            'Sustainability',
            'The running costs of the month changed since they were read',
            { month: s.month },
          ),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: RunningCostsRow): RunningCostsSnapshot {
  return { id: row.id, version: row.version, month: row.month, amount: row.amount };
}
