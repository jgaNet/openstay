import { ApprovalIntention, ApprovalOutcome, ApprovalUses } from '@SharedKernel/Application/Approvals';

/**
 * An administrator's approval of a decision on a report (ADR 100, ADR 117), asked of Accounts through a port Moderation owns: used
 * once, before the decision's transaction begins, for the operation's name and the report's digest as Moderation computes it now;
 * given back when the decision is then refused. A refusal is one of Moderation's own: ApprovalNotFound, ApprovalNotGranted,
 * ApprovalExpired, ApprovalAlreadyUsed, ApprovalMismatch.
 */
export type IApprovals = ApprovalUses;

/** What an operation runs on and what its outcome says of its approval (ADR 119): the shared kernel's words, which Moderation speaks. */
export type { ApprovalIntention, ApprovalOutcome };
