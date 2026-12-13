import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { DonationLedgerEntry, IDonationLedger } from '@Contexts/Payments/Application/Ports/IDonationLedger';

/**
 * The donations' movements Port Ouvert saw the provider confirm: one line per charge and per fee, under the donation's reference. These
 * are not the host's ledger (`statement_lines`): a donation is on no host's statement, only on the day's reconciliation (feature 80).
 */
export const DONATION_LINES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS donation_lines (
    seq SERIAL PRIMARY KEY,
    fact TEXT NOT NULL UNIQUE,
    at TEXT NOT NULL,
    type TEXT NOT NULL,
    reference TEXT NOT NULL,
    amount INTEGER NOT NULL
  );
`;

/** Writes the donations' lines in the transaction that confirmed the money. `fact` is unique, so a line is written once. */
export class PostgresDonationLedger implements IDonationLedger {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', DONATION_LINES_SCHEMA);
  }

  async record(entries: DonationLedgerEntry[]): Promise<void> {
    for (const entry of entries) {
      await this.database.run(
        `INSERT INTO donation_lines (fact, at, type, reference, amount) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        entry.fact,
        entry.at,
        entry.type,
        entry.reference,
        entry.amount,
      );
    }
  }
}
