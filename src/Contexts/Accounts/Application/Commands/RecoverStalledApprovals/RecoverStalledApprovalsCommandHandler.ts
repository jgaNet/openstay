import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IApprovalRuns } from '@Contexts/Accounts/Application/Ports/IApprovalRuns';
import { IApprovals } from '@Contexts/Accounts/Application/Ports/IApprovals';
import { APPROVAL_RUN_LEASE_MS } from '@Contexts/Accounts/Domain/Approval/Approval';

import { RecoverStalledApprovalsCommandEvent } from './RecoverStalledApprovalsCommandEvent';

/** At most this many approvals are recovered by one run; a longer backlog is taken by the next run. */
export const RECOVERY_BATCH = 100;

/**
 * Recovers the approvals whose operation stopped (ADR 203): used longer ago than the lease and never settled, after a process stopped
 * between the use and the settlement. One whose operation's run is recorded ran: it is settled executed, with no answer, the answer
 * being lost with the process. One whose run is not recorded never committed: it is given back, and announced again while it is
 * valid, so that the context that owns the operation runs it, once — its run key keeps a run that committed meanwhile from running
 * twice.
 */
export class RecoverStalledApprovalsCommandHandler extends CommandHandler<RecoverStalledApprovalsCommandEvent> {
  constructor(
    private readonly approvals: IApprovals,
    private readonly runs: IApprovalRuns,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_event: RecoverStalledApprovalsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const stalled = await this.approvals.findStalled(new Date(at.getTime() - APPROVAL_RUN_LEASE_MS), RECOVERY_BATCH);

    let executed = 0;
    for (const approval of stalled) {
      const ran = await this.runs.ran(approval._id.value);
      const recovered = ran
        ? approval.settleExecuted({ by: approval.accountId, result: null, at })
        : approval.recover({ at });
      if (recovered.isFailure()) return recovered;
      if (ran) executed++;
    }

    for (const approval of stalled) {
      const saved = await this.approvals.save(approval);
      if (saved.isFailure()) return saved;
    }
    for (const approval of stalled) this.publishDomainEvents(approval, context);
    return Result.ok({ executed, givenBack: stalled.length - executed });
  }
}
