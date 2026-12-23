import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { FeatureActivation } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivation';
import { IFeatureActivationRepository } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationRepository';

import { ACTIVATION_COLUMNS, ACTIVATIONS_SCHEMA, ActivationRow } from './ActivationsSchema';

/**
 * The activations in the database, read as the aggregate and saved at the version they were read at (CONC-OPTIMISTIC). The first save
 * of a feature inserts its row; a second writer of a feature never reserved finds the row there and is refused with a
 * ConcurrencyConflict, as is a later save while the stored version is no longer the one read.
 */
export class PostgresFeatureActivations implements IFeatureActivationRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('activations', ACTIVATIONS_SCHEMA);
  }

  async findByFeature(feature: string): Promise<FeatureActivation | undefined> {
    const row = await this.database.get<ActivationRow>(
      `SELECT ${ACTIVATION_COLUMNS} FROM feature_activations WHERE feature = ?`,
      feature,
    );
    return row ? activationOf(row) : undefined;
  }

  async findReservedEndingBy(by: Date): Promise<FeatureActivation[]> {
    const rows = await this.database.all<ActivationRow>(
      `SELECT ${ACTIVATION_COLUMNS} FROM feature_activations WHERE status = 'reserved' AND until <= ? ORDER BY until, feature`,
      by.toISOString(),
    );
    return rows.map(activationOf);
  }

  async save(activation: FeatureActivation): Promise<IResult<undefined>> {
    const s = activation.toSnapshot();
    const beneficiaries = JSON.stringify(s.beneficiaries);
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              `INSERT INTO feature_activations (${ACTIVATION_COLUMNS}) VALUES (?, 1, ?, ?, ?, ?, ?) ON CONFLICT (feature) DO NOTHING`,
              s.feature,
              s.status,
              beneficiaries,
              s.until,
              s.noticedFor,
              s.openedAt,
            )
          : await this.database.run(
              `UPDATE feature_activations SET version = ?, status = ?, beneficiaries_json = ?, until = ?, noticed_for = ?, opened_at = ?
               WHERE feature = ? AND version = ?`,
              s.version + 1,
              s.status,
              beneficiaries,
              s.until,
              s.noticedFor,
              s.openedAt,
              s.feature,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Activations', 'The activation changed since it was read', {
            feature: s.feature,
          }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function activationOf(row: ActivationRow): FeatureActivation {
  return FeatureActivation.fromSnapshot({
    feature: row.feature,
    version: row.version,
    status: row.status,
    beneficiaries: JSON.parse(row.beneficiaries_json),
    until: row.until,
    noticedFor: row.noticed_for,
    openedAt: row.opened_at,
  });
}
