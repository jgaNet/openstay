import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ITransferProofFiles } from '@Contexts/Payments/Application/Ports/ITransferProofFiles';

/** The bytes of the proofs of transfer, in the `payments` schema: one row per proof, written once and never changed (feature 73). */
export const TRANSFER_PROOF_FILES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS transfer_proof_files (
    id TEXT NOT NULL PRIMARY KEY,
    type TEXT NOT NULL,
    bytes BYTEA NOT NULL
  );
`;

/**
 * The file store of the proofs: the bytes live in the database, so a proof sent through one server is downloaded through another on the
 * same database, and after a restart. Its writes join the unit of work of the command that makes them.
 */
export class PostgresTransferProofFiles implements ITransferProofFiles {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', TRANSFER_PROOF_FILES_SCHEMA);
  }

  async put(proofId: string, file: { type: string; bytes: Uint8Array }): Promise<void> {
    await this.database.run(
      'INSERT INTO transfer_proof_files (id, type, bytes) VALUES (?, ?, ?)',
      proofId,
      file.type,
      Buffer.from(file.bytes),
    );
  }
}
