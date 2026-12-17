import { IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IExperiencePhotoFiles } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFiles';

/** The bytes of the experiences' photos, in the `experiences` schema, when the stand-in store is wired: one row per object. */
export const EXPERIENCE_PHOTO_FILES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS experience_photo_files (
    key TEXT NOT NULL PRIMARY KEY,
    type TEXT NOT NULL,
    bytes BYTEA NOT NULL
  );
`;

/**
 * The stand-in for the bucket, as Listings' (ADR 108): what the end-to-end suites and a developer without a bucket use
 * (`PHOTOS_LOCAL=true`). The bytes live in the database and are served by the application itself, under its own address
 * (`GET /v1/photos/{key}`, the key under `experiences/`, wired by the composition root), so the read model carries a public address as
 * it does with the bucket. Its writes and deletes join the unit of work of the command that makes them, so a refused add keeps nothing.
 */
export class PostgresExperiencePhotoFiles implements IExperiencePhotoFiles {
  constructor(
    private readonly database: PostgresDatabase,
    /** The address the application is served at, read when a photo is put: the server's own once it listens, or `PUBLIC_URL`. */
    private readonly publicBaseUrl: () => string,
  ) {
    database.declare('experiences', EXPERIENCE_PHOTO_FILES_SCHEMA);
  }

  async put(key: string, file: { type: string; bytes: Uint8Array }): Promise<IResult<{ url: string }>> {
    await this.database.run(
      'INSERT INTO experience_photo_files (key, type, bytes) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET type = EXCLUDED.type, bytes = EXCLUDED.bytes',
      key,
      file.type,
      Buffer.from(file.bytes),
    );
    const base = this.publicBaseUrl().replace(/\/+$/, '');
    return Result.ok({ url: `${base}/photos/${key.split('/').map(encodeURIComponent).join('/')}` });
  }

  async remove(key: string): Promise<IResult<undefined>> {
    await this.database.run('DELETE FROM experience_photo_files WHERE key = ?', key);
    return Result.ok();
  }

  /** The bytes under `key` with their type, for the route that serves them; null when there is no such object. */
  async get(key: string): Promise<{ type: string; bytes: Uint8Array } | null> {
    const row = await this.database.get<{ type: string; bytes: Buffer }>(
      'SELECT type, bytes FROM experience_photo_files WHERE key = ?',
      key,
    );
    return row ? { type: row.type, bytes: new Uint8Array(row.bytes) } : null;
  }
}
