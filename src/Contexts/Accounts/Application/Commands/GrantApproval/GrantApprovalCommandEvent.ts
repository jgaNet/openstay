import { CommandEvent } from '@Architecture/Domain';

/** The person grants one of their approvals, on OpenStay's page, under their own session (ADR 100). */
export class GrantApprovalCommandEvent extends CommandEvent<{ approvalId: string }> {}
