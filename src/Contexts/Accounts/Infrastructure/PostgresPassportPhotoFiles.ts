import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IPassportPhotoFiles } from '@Contexts/Accounts/Application/Ports/IPassportPhotoFiles';

/**
 * The bytes of the passport photos, in the `accounts` schema (ADR 145): one row per photo, written with the fact that set it and
 * deleted when it is replaced, removed or erased, in the same transaction. Never a public address.
 */
export const PASSPORT_PHOTOS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS passport_photos (
    id TEXT NOT NULL PRIMARY KEY,
    type TEXT NOT NULL,
    bytes BYTEA NOT NULL
  );
`;

export class PostgresPassportPhotoFiles implements IPassportPhotoFiles {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', PASSPORT_PHOTOS_SCHEMA);
  }

  async put(photoId: string, file: { type: string; bytes: Uint8Array }): Promise<void> {
    await this.database.run(
      'INSERT INTO passport_photos (id, type, bytes) VALUES (?, ?, ?)',
      photoId,
      file.type,
      Buffer.from(file.bytes),
    );
  }

  async delete(photoIds: string[]): Promise<void> {
    if (photoIds.length === 0) return;
    await this.database.run(
      'DELETE FROM passport_photos WHERE id IN (SELECT value FROM json_array_elements_text(?::json))',
      JSON.stringify(photoIds),
    );
  }
}
