import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Beneficiary, sameBeneficiary } from '@Contexts/Activations/Domain/FeatureActivation/Beneficiary';
import { IFeatureActivationQueries } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationQueries';
import { ActivationRecord, standingAt } from '@Contexts/Activations/Domain/FeatureActivation/ReadModels';

import { ACTIVATION_COLUMNS, ACTIVATIONS_SCHEMA, ActivationRow } from './ActivationsSchema';

/** The activations read from the database, as they are kept; how each stands at an instant is the read models' to derive. */
export class PostgresFeatureActivationQueries implements IFeatureActivationQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('activations', ACTIVATIONS_SCHEMA);
  }

  async all(): Promise<ActivationRecord[]> {
    const rows = await this.database.all<ActivationRow>(
      `SELECT ${ACTIVATION_COLUMNS} FROM feature_activations ORDER BY feature`,
    );
    return rows.map(recordOf);
  }

  async byFeature(feature: string): Promise<ActivationRecord | undefined> {
    const row = await this.database.get<ActivationRow>(
      `SELECT ${ACTIVATION_COLUMNS} FROM feature_activations WHERE feature = ?`,
      feature,
    );
    return row ? recordOf(row) : undefined;
  }

  async isOpenTo(feature: string, beneficiary: Beneficiary, at: Date): Promise<boolean> {
    const standing = standingAt(await this.byFeature(feature), at);
    return standing.state !== 'reserved' || standing.beneficiaries.some(each => sameBeneficiary(each, beneficiary));
  }
}

function recordOf(row: ActivationRow): ActivationRecord {
  return {
    feature: row.feature,
    status: row.status,
    beneficiaries: JSON.parse(row.beneficiaries_json),
    until: row.until,
    openedAt: row.opened_at,
  };
}
