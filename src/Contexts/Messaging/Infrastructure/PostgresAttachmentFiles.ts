import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IAttachmentFiles, StoredFile } from '@Contexts/Messaging/Application/Ports/IAttachmentFiles';

/** The bytes of the uploads, in the `messaging` schema: one row per upload, written once and never changed. */
export const ATTACHMENT_FILES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS attachment_files (
    id TEXT NOT NULL PRIMARY KEY,
    type TEXT NOT NULL,
    bytes BYTEA NOT NULL
  );
`;

/**
 * The file store for the benchmark: the bytes live in the database, so an upload made through one server is downloaded through another
 * on the same database, and after a restart. Its writes join the unit of work of the command that makes them.
 */
export class PostgresAttachmentFiles implements IAttachmentFiles {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('messaging', ATTACHMENT_FILES_SCHEMA);
  }

  async put(id: string, file: StoredFile): Promise<void> {
    await this.database.run(
      'INSERT INTO attachment_files (id, type, bytes) VALUES (?, ?, ?)',
      id,
      file.type,
      Buffer.from(file.bytes),
    );
  }

  async find(id: string): Promise<StoredFile | null> {
    const row = await this.database.get<{ type: string; bytes: Buffer }>(
      'SELECT type, bytes FROM attachment_files WHERE id = ?',
      id,
    );
    if (!row) return null;
    return { type: row.type, bytes: new Uint8Array(row.bytes) };
  }
}
