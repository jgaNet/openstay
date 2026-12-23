/**
 * The activations table (the feature-reservations storm): one row per reservable feature an administrator reserved or opened, keyed by
 * the feature's name. `status` is `reserved` or `open`; `beneficiaries_json` the organisations and accounts the reservation names, a JSON
 * list of `{ kind, id }`; `until` its end, an ISO instant, kept once the feature is open; `noticed_for` the end its thirty days' notice
 * was said for, null while it was not; `opened_at` when it opened, null while reserved. `version` is the one the aggregate was read at
 * and saved over (CONC-OPTIMISTIC).
 */
export const ACTIVATIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS feature_activations (
    feature TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    status TEXT NOT NULL,
    beneficiaries_json TEXT NOT NULL,
    until TEXT,
    noticed_for TEXT,
    opened_at TEXT
  );
`;

/** One activation row, as the database keeps it. */
export type ActivationRow = {
  feature: string;
  version: number;
  status: 'reserved' | 'open';
  beneficiaries_json: string;
  until: string | null;
  noticed_for: string | null;
  opened_at: string | null;
};

export const ACTIVATION_COLUMNS = 'feature, version, status, beneficiaries_json, until, noticed_for, opened_at';
