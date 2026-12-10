import { ApprovalIntention, ApprovalOutcome, ApprovalUses } from '@SharedKernel/Application/Approvals';

/**
 * An administrator's approval of a message to a group (ADR 100, ADR 133), asked of Accounts through a port Messaging owns: used
 * once, before the decision's transaction begins, for the operation's name and the message's digest as Messaging computes it now;
 * given back when the decision is then refused. A refusal is one of Messaging's own: ApprovalNotFound, ApprovalNotGranted,
 * ApprovalExpired, ApprovalAlreadyUsed, ApprovalMismatch.
 */
export type IApprovals = ApprovalUses;

/** What an operation runs on and what its outcome says of its approval (ADR 119): the shared kernel's words, which Messaging speaks. */
export type { ApprovalIntention, ApprovalOutcome };
