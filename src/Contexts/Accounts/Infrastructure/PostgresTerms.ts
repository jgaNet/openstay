import { IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ITermsQueries } from '@Contexts/Accounts/Domain/Terms/Ports/ITermsQueries';
import { ITermsVersions } from '@Contexts/Accounts/Domain/Terms/Ports/ITermsVersions';
import { TermsVersionExists } from '@Contexts/Accounts/Domain/Terms/TermsExceptions';
import { TermsView, UpcomingTermsView } from '@Contexts/Accounts/Domain/Terms/TermsReadModels';
import { TermsVersion } from '@Contexts/Accounts/Domain/Terms/TermsVersion';

/**
 * The versions of the terms, in the order they were published: `seq` is that order (request 98). Each takes effect at `effective_at`
 * (terms, article 4.2), an ISO instant as `toISOString()` writes it, so that the text orders as the time does: the version in force at
 * an instant is the one that took effect last, of two at the same instant the one saved last. A version stored before the date was kept
 * took effect at its publication. A version name is unique: a version is never published twice, and never changed.
 */
export const TERMS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS terms_versions (
    seq BIGSERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    version_name TEXT NOT NULL UNIQUE,
    text TEXT NOT NULL,
    published_by TEXT NOT NULL,
    published_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE terms_versions ADD COLUMN IF NOT EXISTS effective_at TEXT;
`;

/** What changed the terms table once (ADR 209): a version stored before the date was kept took effect at its publication. */
export const TERMS_MIGRATIONS: [id: string, sql: string][] = [
  [
    '2026-12-16-terms-effective-at',
    `
  UPDATE terms_versions SET effective_at = published_at WHERE effective_at IS NULL;
  ALTER TABLE terms_versions ALTER COLUMN effective_at SET NOT NULL;
`,
  ],
];

/** The version in force at an instant (the first parameter), and the next one announced after it. */
const IN_FORCE = 'WHERE effective_at <= ? ORDER BY effective_at DESC, seq DESC LIMIT 1';
const UPCOMING = 'WHERE effective_at > ? ORDER BY effective_at ASC, seq ASC LIMIT 1';
const VIEW = 'SELECT version_name, text, published_at, effective_at FROM terms_versions';

type TermsRow = {
  id: string;
  version_name: string;
  text: string;
  published_by: string;
  published_at: string;
  effective_at: string;
  version: number;
};

function toAggregate(row: TermsRow): TermsVersion {
  return TermsVersion.fromSnapshot({
    id: row.id,
    versionName: row.version_name,
    text: row.text,
    publishedBy: row.published_by,
    publishedAt: row.published_at,
    effectiveAt: row.effective_at,
    version: row.version,
  });
}

/** The versions of the terms, kept as aggregates and read as views from the same table (request 98). */
export class PostgresTerms implements ITermsVersions {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', TERMS_SCHEMA);
    for (const [id, sql] of TERMS_MIGRATIONS) database.migration(id, 'accounts', sql);
  }

  /**
   * Read by a publication only, under the one lock of the terms (ADR 217): two publications are decided one after the other, the
   * second on the version in force the first may have made (ADR 214, I12). An acceptance does not read it, and takes no lock.
   */
  async findByVersion(version: string): Promise<TermsVersion | null> {
    await this.database.lock('terms');
    const row = await this.database.get<TermsRow>('SELECT * FROM terms_versions WHERE version_name = ?', version);
    return row ? toAggregate(row) : null;
  }

  async findInForce(at: Date): Promise<TermsVersion | null> {
    const row = await this.database.get<TermsRow>(`SELECT * FROM terms_versions ${IN_FORCE}`, at.toISOString());
    return row ? toAggregate(row) : null;
  }

  async findUpcoming(at: Date): Promise<TermsVersion | null> {
    const row = await this.database.get<TermsRow>(`SELECT * FROM terms_versions ${UPCOMING}`, at.toISOString());
    return row ? toAggregate(row) : null;
  }

  async save(terms: TermsVersion): Promise<IResult<undefined>> {
    const snapshot = terms.toSnapshot();
    try {
      await this.database.run(
        'INSERT INTO terms_versions (id, version_name, text, published_by, published_at, effective_at, version) VALUES (?, ?, ?, ?, ?, ?, ?)',
        snapshot.id,
        snapshot.versionName,
        snapshot.text,
        snapshot.publishedBy,
        snapshot.publishedAt,
        snapshot.effectiveAt,
        1,
      );
    } catch (error) {
      // A unique violation: the version name is published already (PostgreSQL error 23505).
      if ((error as { code?: string }).code === '23505') {
        return Result.fail(new TermsVersionExists(snapshot.versionName));
      }
      throw error;
    }
    return Result.ok();
  }
}

/** The versions of the terms as readers read them: the one in force, the next one announced, and any one by its name (request 98). */
export class PostgresTermsQueries implements ITermsQueries {
  constructor(private readonly database: PostgresDatabase) {}

  findInForce(at: Date): Promise<TermsView | null> {
    return this.view(`${VIEW} ${IN_FORCE}`, at.toISOString());
  }

  async findUpcoming(at: Date): Promise<UpcomingTermsView | null> {
    const row = await this.database.get<{ version_name: string; published_at: string; effective_at: string }>(
      `SELECT version_name, published_at, effective_at FROM terms_versions ${UPCOMING}`,
      at.toISOString(),
    );
    return row ? { version: row.version_name, effectiveAt: row.effective_at, publishedAt: row.published_at } : null;
  }

  findByVersion(version: string): Promise<TermsView | null> {
    return this.view(`${VIEW} WHERE version_name = ?`, version);
  }

  private async view(sql: string, ...params: unknown[]): Promise<TermsView | null> {
    const row = await this.database.get<{
      version_name: string;
      text: string;
      published_at: string;
      effective_at: string;
    }>(sql, ...params);
    return row
      ? { version: row.version_name, text: row.text, publishedAt: row.published_at, effectiveAt: row.effective_at }
      : null;
  }
}
