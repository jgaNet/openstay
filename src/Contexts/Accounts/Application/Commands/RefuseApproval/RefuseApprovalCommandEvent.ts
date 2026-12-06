import { CommandEvent } from '@Architecture/Domain';

/** The person refuses one of their approvals, on OpenStay's page, under their own session (ADR 119): nothing will run on it. */
export class RefuseApprovalCommandEvent extends CommandEvent<{ approvalId: string }> {}
