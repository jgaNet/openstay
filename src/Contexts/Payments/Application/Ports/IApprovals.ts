import { ApprovalIntention, ApprovalOutcome, ApprovalUses } from '@SharedKernel/Application/Approvals';

/**
 * The person's approval of an engaging operation (ADR 100), asked of Accounts through a port Payments owns: used once, before the
 * operation's transaction begins (that one holds the write turn, ADR 47), for the operation's name and the refund's digest as
 * Payments computes it now; given back when the operation is then refused. A refusal is one of Payments' own: ApprovalNotFound,
 * ApprovalNotGranted, ApprovalExpired, ApprovalAlreadyUsed, ApprovalMismatch.
 */
export type IApprovals = ApprovalUses;

/** What an operation runs on and what its outcome says of its approval (ADR 119): the shared kernel's words, which Payments speaks. */
export type { ApprovalIntention, ApprovalOutcome };
