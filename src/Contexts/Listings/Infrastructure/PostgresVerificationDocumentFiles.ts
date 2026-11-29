import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IVerificationDocumentFiles } from '@Contexts/Listings/Application/Ports/IVerificationDocumentFiles';

/**
 * The bytes of the verification documents, in the `listings` schema (feature 106): one row per document, written once with the fact
 * that sent it, and deleted at the decision — or when a document of the same kind replaces it — in the same transaction.
 */
export const VERIFICATION_DOCUMENT_FILES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS listing_verification_document_files (
    id TEXT NOT NULL PRIMARY KEY,
    type TEXT NOT NULL,
    bytes BYTEA NOT NULL
  );
`;

/**
 * The file store of the verification documents: the bytes live in the database, so a document sent through one server is read through
 * another on the same database, and after a restart. Its writes and deletes join the unit of work of the command that makes them, so
 * nothing of a refused document is kept, and nothing of a decided request stays.
 */
export class PostgresVerificationDocumentFiles implements IVerificationDocumentFiles {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('listings', VERIFICATION_DOCUMENT_FILES_SCHEMA);
  }

  async put(documentId: string, file: { type: string; bytes: Uint8Array }): Promise<void> {
    await this.database.run(
      'INSERT INTO listing_verification_document_files (id, type, bytes) VALUES (?, ?, ?)',
      documentId,
      file.type,
      Buffer.from(file.bytes),
    );
  }

  async delete(documentIds: string[]): Promise<void> {
    if (documentIds.length === 0) return;
    await this.database.run(
      'DELETE FROM listing_verification_document_files WHERE id IN (SELECT value FROM json_array_elements_text(?::json))',
      JSON.stringify(documentIds),
    );
  }
}
