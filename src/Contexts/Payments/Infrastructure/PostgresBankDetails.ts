import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { BankDetails, BankDetailsSnapshot } from '@Contexts/Payments/Domain/BankDetails/BankDetails';
import { IBankDetailsRepository } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsRepository';

/** One row the bank details of a host. `host_id` is unique: a host has one set, whatever the rule above it says. */
export const BANK_DETAILS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS bank_details (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL UNIQUE,
    iban TEXT NOT NULL,
    holder TEXT NOT NULL,
    iban_changed_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
`;

type BankDetailsRow = {
  id: string;
  host_id: string;
  iban: string;
  holder: string;
  iban_changed_at: string;
  version: number;
};

/**
 * The bank details in the database. New details are written at version 0 and stored at 1; a replacement is stored at the version it was
 * read at plus one, and only if the row is still at that version (a conflict otherwise, and so is a second first write for a host).
 */
export class PostgresBankDetails implements IBankDetailsRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', BANK_DETAILS_SCHEMA);
  }

  async findByHost(hostId: string): Promise<BankDetails | null> {
    const row = await this.database.get<BankDetailsRow>('SELECT * FROM bank_details WHERE host_id = ?', hostId);
    return row ? BankDetails.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(details: BankDetails): Promise<IResult<undefined>> {
    const s = details.toSnapshot();
    try {
      const changes =
        details.version === 0
          ? await this.database.run(
              'INSERT INTO bank_details (id, host_id, iban, holder, iban_changed_at, version) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT (host_id) DO NOTHING',
              s.id,
              s.hostId,
              s.iban,
              s.holder,
              s.ibanChangedAt,
            )
          : await this.database.run(
              'UPDATE bank_details SET iban = ?, holder = ?, iban_changed_at = ?, version = ? WHERE id = ? AND version = ?',
              s.iban,
              s.holder,
              s.ibanChangedAt,
              details.version + 1,
              s.id,
              details.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'Bank details changed under this write', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: BankDetailsRow): BankDetailsSnapshot {
  return {
    id: row.id,
    hostId: row.host_id,
    iban: row.iban,
    holder: row.holder,
    ibanChangedAt: row.iban_changed_at,
    version: row.version,
  };
}
