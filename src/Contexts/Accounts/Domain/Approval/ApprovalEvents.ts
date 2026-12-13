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

/**
 * The person granted the approval, on Port Ouvert's page, under their own session. It carries what the operation runs with (ADR 119):
 * the client that asked, or null, and the arguments the approval holds, as they were when it was granted.
 */
export class ApprovalGrantedEvent extends DomainEvent<{
  approvalId: string;
  accountId: string;
  clientId: string | null;
  operation: string;
  intentionId: string;
  arguments: Record<string, unknown>;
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

/** The person said no, on Port Ouvert's page (ADR 119): the approval is refused for good, and nothing runs on it. */
export class ApprovalRefusedEvent extends DomainEvent<{
  approvalId: string;
  accountId: string;
  operation: string;
  intentionId: string;
  at: string;
}> {}

/**
 * The person asked to try a granted approval again, after a rule refused its operation or before it was ever settled (ADR 119):
 * the grant is announced again, with what the operation runs with, as when it was granted.
 */
export class ApprovalRetriedEvent extends DomainEvent<{
  approvalId: string;
  accountId: string;
  clientId: string | null;
  operation: string;
  intentionId: string;
  arguments: Record<string, unknown>;
  at: string;
}> {}

/** The operation ran on the approval and succeeded (ADR 119); `result` is the command's answer, as JSON (`null` when it answered nothing). */
export class ApprovalExecutedEvent extends DomainEvent<{
  approvalId: string;
  accountId: string;
  operation: string;
  intentionId: string;
  result: string;
  at: string;
}> {}

/**
 * The operation a rule refused, after the approval was granted (ADR 119): `error` is the rule's name, `status` the HTTP status the
 * same refusal has over the API. The approval is given back, to be tried again while it stands.
 */
export class ApprovalFailedEvent extends DomainEvent<{
  approvalId: string;
  accountId: string;
  operation: string;
  intentionId: string;
  error: string;
  status: number;
  at: string;
}> {}
