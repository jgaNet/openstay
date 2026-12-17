import { ApprovalIntention, ApprovalOutcome, ApprovalUses } from '@SharedKernel/Application/Approvals';

/**
 * The person's approval of an engaging operation (ADR 100), asked of Accounts through a port Experiences owns: used once, before the
 * operation's transaction begins (that one holds the write turn, ADR 47), for the operation's name and the experience's digest as
 * Experiences computes it now; given back when the operation is then refused, settled with its outcome (ADR 119). A refusal is one of
 * Experiences' own: ApprovalNotFound, ApprovalNotGranted, ApprovalExpired, ApprovalAlreadyUsed, ApprovalMismatch, ApprovalRefused.
 */
export type IApprovals = ApprovalUses;

/** What an operation runs on and what its outcome says of its approval (ADR 119): the shared kernel's words, which Experiences speaks. */
export type { ApprovalIntention, ApprovalOutcome };
