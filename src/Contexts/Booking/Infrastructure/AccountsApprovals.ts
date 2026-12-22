import { Exception, IResult, Result } from '@Architecture/Domain';

import { ApprovalIntention, ApprovalOutcome, IApprovals } from '@Contexts/Booking/Application/Ports/IApprovals';
import {
  ApprovalAlreadyUsed,
  ApprovalExpired,
  ApprovalMismatch,
  ApprovalNotFound,
  ApprovalNotGranted,
  ApprovalRefused,
} from '@Contexts/Booking/Domain/Booking/ApprovalExceptions';
import { IApprovalUses } from '@Contexts/Accounts/Domain/Approval/Ports/IApprovalUses';

/**
 * Answers Booking's Approvals port from Accounts (ADR 100): a use, a give-back and a settlement (ADR 119), each in a transaction of Accounts' own through
 * the port Accounts offers for it. Accounts' refusals reach Booking as Booking's own, so that Booking names what it refused:
 * an approval that is not the caller's, or not there, is not found; one bound to another operation or digest is a mismatch.
 */
export class AccountsApprovals implements IApprovals {
  constructor(private readonly uses: IApprovalUses) {}

  async use(
    approvalId: string,
    accountId: string,
    clientId: string | null,
    operation: string,
    intention: ApprovalIntention,
    digest: string,
    at: Date,
  ): Promise<IResult<undefined>> {
    const used = await this.uses.use(approvalId, accountId, clientId, operation, intention, digest, at);
    return used.isFailure() ? Result.fail(translate(used.error)) : Result.ok();
  }

  async giveBack(approvalId: string, accountId: string): Promise<IResult<undefined>> {
    const given = await this.uses.giveBack(approvalId, accountId);
    return given.isFailure() ? Result.fail(translate(given.error)) : Result.ok();
  }

  async settle(approvalId: string, accountId: string, outcome: ApprovalOutcome, at: Date): Promise<IResult<undefined>> {
    const settled = await this.uses.settle(approvalId, accountId, outcome, at);
    return settled.isFailure() ? Result.fail(translate(settled.error)) : Result.ok();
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
      return new ApprovalMismatch(differsOf(error));
    case 'ApprovalRefused':
      return new ApprovalRefused();
    default:
      return new ApprovalNotFound();
  }
}

/** What Accounts says differs from the approval, by name; nothing when it says nothing. */
function differsOf(error: unknown): string[] {
  const differs = (Exception.isException(error) ? (error.context as { differs?: unknown }) : undefined)?.differs;
  return Array.isArray(differs) ? differs.filter((name): name is string => typeof name === 'string') : [];
}
