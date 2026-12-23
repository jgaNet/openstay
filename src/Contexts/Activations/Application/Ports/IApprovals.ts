import { ApprovalIntention, ApprovalOutcome, ApprovalUses } from '@SharedKernel/Application/Approvals';

/**
 * An administrator's approval of a decision on a feature's activation (ADR 117, ADR 222), asked of Accounts through a port Activations
 * owns: used once, before the decision's transaction begins, for the operation's name and the activation's digest as Activations
 * computes it now; given back when the decision is then refused. A refusal is one of Activations' own: ApprovalNotFound,
 * ApprovalNotGranted, ApprovalExpired, ApprovalAlreadyUsed, ApprovalMismatch.
 */
export type IApprovals = ApprovalUses;

/** What an operation runs on and what its outcome says of its approval (ADR 119): the shared kernel's words, which Activations speaks. */
export type { ApprovalIntention, ApprovalOutcome };
