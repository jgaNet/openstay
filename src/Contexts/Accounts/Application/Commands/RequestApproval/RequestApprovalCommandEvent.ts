import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks the signed-in account for an approval of one engaging operation on one intention (ADR 100): the operation's public name,
 * the intention's id, the digest the intention's context answered with it, and when the intention expires (ISO 8601).
 */
export class RequestApprovalCommandEvent extends CommandEvent<{
  operation: string;
  intentionId: string;
  digest: string;
  expiresAt: string;
}> {}
