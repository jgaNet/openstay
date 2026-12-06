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
    return rows.map(row => viewOf(row, at));
  }

  async findViewOf(approvalId: string, accountId: string, at: Date): Promise<ApprovalView | null> {
    const row = await this.database.get<ApprovalRow>(
      'SELECT * FROM approvals WHERE id = ? AND account_id = ?',
      approvalId,
      accountId,
    );
    return row ? viewOf(row, at) : null;
  }
}

function viewOf(row: ApprovalRow, at: Date): ApprovalView {
  const snapshot = toSnapshot(row);
  const approval = Approval.fromSnapshot(snapshot);
  return {
    id: snapshot.id,
    operation: snapshot.operation,
    intentionId: snapshot.intentionId,
    digest: snapshot.digest,
    arguments: snapshot.arguments,
    client: snapshot.clientId === null ? null : { id: snapshot.clientId, name: snapshot.clientName },
    status: approval.status(at),
    requestedAt: snapshot.requestedAt,
    grantedAt: snapshot.grantedAt,
    executedAt: snapshot.executedAt,
    failedAt: snapshot.failedAt,
    refusedAt: snapshot.refusedAt,
    expiresAt: snapshot.expiresAt,
    result: snapshot.result,
    error: snapshot.error,
    executing: approval.executing,
  };
}
