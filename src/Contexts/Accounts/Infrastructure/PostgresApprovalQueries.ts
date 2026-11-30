import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Approval } from '@Contexts/Accounts/Domain/Approval/Approval';
import { IApprovalQueries } from '@Contexts/Accounts/Domain/Approval/Ports/IApprovalQueries';
import { ApprovalView } from '@Contexts/Accounts/Domain/Approval/ApprovalReadModels';

import { ApprovalRow, toSnapshot } from './PostgresApprovals';

/** The approvals' read models, read from the table PostgresApprovals keeps; where each stands is the aggregate's word, at `at`. */
export class PostgresApprovalQueries implements IApprovalQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findViewsOf(accountId: string, at: Date): Promise<ApprovalView[]> {
    const rows = await this.database.all<ApprovalRow>(
      'SELECT * FROM approvals WHERE account_id = ? ORDER BY seq DESC',
      accountId,
    );
    return rows.map(row => {
      const snapshot = toSnapshot(row);
      return {
        id: snapshot.id,
        operation: snapshot.operation,
        intentionId: snapshot.intentionId,
        digest: snapshot.digest,
        client: snapshot.clientId === null ? null : { id: snapshot.clientId, name: snapshot.clientName },
        requestedAt: snapshot.requestedAt,
        expiresAt: snapshot.expiresAt,
        grantedAt: snapshot.grantedAt,
        usedAt: snapshot.usedAt,
        status: Approval.fromSnapshot(snapshot).status(at),
      };
    });
  }
}
