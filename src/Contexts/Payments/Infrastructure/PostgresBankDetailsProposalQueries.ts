import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { BankDetailsProposalRecord } from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';
import { IBankDetailsProposalQueries } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsProposalQueries';

import { BankDetailsProposalRow } from './PostgresBankDetailsProposals';

/** The proposals as read models, over the table the repository keeps (PostgresBankDetailsProposals). */
export class PostgresBankDetailsProposalQueries implements IBankDetailsProposalQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findRecord(id: string): Promise<BankDetailsProposalRecord | null> {
    const row = await this.database.get<BankDetailsProposalRow>(
      'SELECT id, host_id, iban, holder, proposed_at, expires_at, applied_at, version FROM bank_details_proposals WHERE id = ?',
      id,
    );
    if (!row) return null;
    return {
      id: row.id,
      hostId: row.host_id,
      iban: row.iban,
      holder: row.holder,
      proposedAt: row.proposed_at,
      expiresAt: row.expires_at,
      appliedAt: row.applied_at,
    };
  }
}
