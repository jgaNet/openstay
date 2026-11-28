import { IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ITermsQueries } from '@Contexts/Accounts/Domain/Terms/Ports/ITermsQueries';
import { ITermsVersions } from '@Contexts/Accounts/Domain/Terms/Ports/ITermsVersions';
import { TermsVersionExists } from '@Contexts/Accounts/Domain/Terms/TermsExceptions';
import { TermsView } from '@Contexts/Accounts/Domain/Terms/TermsReadModels';
import { TermsVersion } from '@Contexts/Accounts/Domain/Terms/TermsVersion';

/**
 * The versions of the terms, in the order they were published: `seq` is that order, so the current version is the last one saved
 * (request 98). A version name is unique: a version is never published twice, and never changed.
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
`;

type TermsRow = {
  id: string;
  version_name: string;
  text: string;
  published_by: string;
  published_at: string;
  version: number;
};

function toAggregate(row: TermsRow): TermsVersion {
  return TermsVersion.fromSnapshot({
    id: row.id,
    versionName: row.version_name,
    text: row.text,
    publishedBy: row.published_by,
    publishedAt: row.published_at,
    version: row.version,
  });
}

/** The versions of the terms, kept as aggregates and read as views from the same table (request 98). */
export class PostgresTerms implements ITermsVersions {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', TERMS_SCHEMA);
  }

  async findByVersion(version: string): Promise<TermsVersion | null> {
    const row = await this.database.get<TermsRow>('SELECT * FROM terms_versions WHERE version_name = ?', version);
    return row ? toAggregate(row) : null;
  }

  async findCurrent(): Promise<TermsVersion | null> {
    const row = await this.database.get<TermsRow>('SELECT * FROM terms_versions ORDER BY seq DESC LIMIT 1');
    return row ? toAggregate(row) : null;
  }

  async save(terms: TermsVersion): Promise<IResult<undefined>> {
    const snapshot = terms.toSnapshot();
    try {
      await this.database.run(
        'INSERT INTO terms_versions (id, version_name, text, published_by, published_at, version) VALUES (?, ?, ?, ?, ?, ?)',
        snapshot.id,
        snapshot.versionName,
        snapshot.text,
        snapshot.publishedBy,
        snapshot.publishedAt,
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

/** The versions of the terms as readers read them: the current one, and any one by its name (request 98). */
export class PostgresTermsQueries implements ITermsQueries {
  constructor(private readonly database: PostgresDatabase) {}

  findCurrent(): Promise<TermsView | null> {
    return this.view('SELECT version_name, text, published_at FROM terms_versions ORDER BY seq DESC LIMIT 1');
  }

  findByVersion(version: string): Promise<TermsView | null> {
    return this.view('SELECT version_name, text, published_at FROM terms_versions WHERE version_name = ?', version);
  }

  private async view(sql: string, ...params: unknown[]): Promise<TermsView | null> {
    const row = await this.database.get<{ version_name: string; text: string; published_at: string }>(sql, ...params);
    return row ? { version: row.version_name, text: row.text, publishedAt: row.published_at } : null;
  }
}
