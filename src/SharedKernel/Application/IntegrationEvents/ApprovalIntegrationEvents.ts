import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * The person granted an approval, on Port Ouvert's page, or asked for its operation to be tried again (ADR 119). Published by Accounts,
 * which knows no operation, for the context that owns `operation` (Listings, Booking, Payments, Moderation): it runs its own
 * command on `intentionId` with `arguments` and the approval, as the account (`accountId`) and the client that asked for it
 * (`clientId`, null when the person asked themselves), and settles the approval with the outcome through its port IApprovals.
 * `approvalId` is the id the approval was born with, the one the asker was answered. `arguments` are the operation's beside the
 * intention, by name, as the approval holds them (`{}` when none).
 */
export class ApprovalGrantedIntegrationEvent extends IntegrationEvent<{
  approvalId: string;
  accountId: string;
  clientId: string | null;
  operation: string;
  intentionId: string;
  arguments: Record<string, unknown>;
}> {}
