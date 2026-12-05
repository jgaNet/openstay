import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  BankDetailsProposal,
  BankDetailsProposalSnapshot,
} from '@Contexts/Payments/Domain/BankDetails/BankDetailsProposal';
import { IBankDetailsProposalRepository } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsProposalRepository';

/** One row per proposal of bank details; `seq` is the order they were made in. */
export const BANK_DETAILS_PROPOSALS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS bank_details_proposals (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL,
    iban TEXT NOT NULL,
    holder TEXT NOT NULL,
    proposed_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    applied_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bank_details_proposals_by_host ON bank_details_proposals (host_id, seq);
`;

export type BankDetailsProposalRow = {
  id: string;
  host_id: string;
  iban: string;
  holder: string;
  proposed_at: string;
  expires_at: string;
  applied_at: string | null;
  version: number;
};

const COLUMNS = 'id, host_id, iban, holder, proposed_at, expires_at, applied_at, version';

/**
 * The proposals in the database. A new proposal is written at version 0 and stored at 1; an application is stored at the version it
 * was read at plus one, and only if the row is still at that version — which is what makes an application the one application.
 */
export class PostgresBankDetailsProposals implements IBankDetailsProposalRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', BANK_DETAILS_PROPOSALS_SCHEMA);
  }

  async findById(id: string): Promise<BankDetailsProposal | null> {
    const row = await this.database.get<BankDetailsProposalRow>(
      `SELECT ${COLUMNS} FROM bank_details_proposals WHERE id = ?`,
      id,
    );
    return row ? BankDetailsProposal.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(proposal: BankDetailsProposal): Promise<IResult<undefined>> {
    const s = proposal.toSnapshot();
    try {
      if (proposal.version === 0) {
        await this.database.run(
          `INSERT INTO bank_details_proposals (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
          s.id,
          s.hostId,
          s.iban,
          s.holder,
          s.proposedAt,
          s.expiresAt,
          s.appliedAt,
        );
        return Result.ok();
      }
      const changes = await this.database.run(
        'UPDATE bank_details_proposals SET applied_at = ?, version = ? WHERE id = ? AND version = ?',
        s.appliedAt,
        proposal.version + 1,
        s.id,
        proposal.version,
      );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'The proposal changed since it was read', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

export function toSnapshot(row: BankDetailsProposalRow): BankDetailsProposalSnapshot {
  return {
    id: row.id,
    hostId: row.host_id,
    iban: row.iban,
    holder: row.holder,
    proposedAt: row.proposed_at,
    expiresAt: row.expires_at,
    appliedAt: row.applied_at,
    version: row.version,
  };
}
