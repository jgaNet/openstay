import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IApprovalRuns } from '@Contexts/Accounts/Application/Ports/IApprovalRuns';

/**
 * Reads the runs the commands recorded under their run key (ADR 203): the inbox's records of the subscribers named `ran:<command>`,
 * whose message is the approval's id. A command that runs on an approval gives the approval's id as its key, so a record under it
 * is that the operation committed.
 */
export class PostgresApprovalRuns implements IApprovalRuns {
  constructor(private readonly database: PostgresDatabase) {}

  async ran(approvalId: string): Promise<boolean> {
    const row = await this.database.get<{ found: number }>(
      "SELECT 1 AS found FROM inbox WHERE subscriber LIKE 'ran:%' AND message_id = ? LIMIT 1",
      approvalId,
    );
    return row !== undefined;
  }
}
