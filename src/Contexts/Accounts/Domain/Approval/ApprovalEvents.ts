import { DomainEvent } from '@Architecture/Domain';

/** An approval was asked of the account for an operation on an intention, bound to it by a digest (ADR 100); `clientId` names the agent that asked, or null. */
export class ApprovalRequestedEvent extends DomainEvent<{
  approvalId: string;
  accountId: string;
  operation: string;
  intentionId: string;
  clientId: string | null;
  expiresAt: string;
}> {}

/** The person granted the approval, on OpenStay's page, under their own session. */
export class ApprovalGrantedEvent extends DomainEvent<{
  approvalId: string;
  accountId: string;
  operation: string;
  intentionId: string;
  at: string;
}> {}

/** The operation ran on the approval: it is spent. */
export class ApprovalUsedEvent extends DomainEvent<{
  approvalId: string;
  accountId: string;
  operation: string;
  intentionId: string;
  at: string;
}> {}
