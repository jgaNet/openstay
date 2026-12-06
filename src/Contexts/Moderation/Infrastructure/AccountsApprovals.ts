import { Exception, IResult, Result } from '@Architecture/Domain';

import { IApprovals } from '@Contexts/Moderation/Application/Ports/IApprovals';
import {
  ApprovalAlreadyUsed,
  ApprovalExpired,
  ApprovalMismatch,
  ApprovalNotFound,
  ApprovalNotGranted,
} from '@Contexts/Moderation/Domain/ModerationCase/ApprovalExceptions';
import { IApprovalUses } from '@Contexts/Accounts/Domain/Approval/Ports/IApprovalUses';

/**
 * Answers Moderation's Approvals port from Accounts (ADR 100): a use and a give-back, each in a transaction of Accounts' own through
 * the port Accounts offers for it. Accounts' refusals reach Moderation as Moderation's own, so that Moderation names what it refused.
 */
export class AccountsApprovals implements IApprovals {
  constructor(private readonly uses: IApprovalUses) {}

  async use(
    approvalId: string,
    accountId: string,
    operation: string,
    digest: string,
    at: Date,
  ): Promise<IResult<undefined>> {
    const used = await this.uses.use(approvalId, accountId, operation, digest, at);
    return used.isFailure() ? Result.fail(translate(used.error)) : Result.ok();
  }

  async giveBack(approvalId: string, accountId: string): Promise<IResult<undefined>> {
    const given = await this.uses.giveBack(approvalId, accountId);
    return given.isFailure() ? Result.fail(translate(given.error)) : Result.ok();
  }
}

function translate(error: unknown): Exception {
  const type = Exception.isException(error) ? error.type : '';
  switch (type) {
    case 'ApprovalNotGranted':
      return new ApprovalNotGranted();
    case 'ApprovalExpired':
      return new ApprovalExpired();
    case 'ApprovalAlreadyUsed':
      return new ApprovalAlreadyUsed();
    case 'ApprovalMismatch':
      return new ApprovalMismatch();
    default:
      return new ApprovalNotFound();
  }
}
