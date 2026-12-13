import { CommandEvent } from '@Architecture/Domain';

/** The person asks for the operation of one of their approvals to be tried again, on Escale's page (ADR 119). */
export class RetryApprovalCommandEvent extends CommandEvent<{ approvalId: string }> {}
