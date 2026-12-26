import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * An account was invited to a trip by a member (ADR 237): Notifications sends it the invitation, as a notice that is always sent.
 * `id` is the invitation's, made by Trips, which the notice is built on; `accountId` the account invited, made then when the
 * address had none; `temporaryPassword` the password it signs in with once to choose its own, and `expiresAt` when it stops
 * working, an ISO-8601 string, both absent for an account that has its own password; `invitedBy` the member's account and `invitedByName` their name, which the email says;
 * `tripName` and `invitationUrl` the trip and the link that joins it.
 */
export class AccountInvitedIntegrationEvent extends IntegrationEvent<{
  id: string;
  accountId: string;
  invitedBy: string;
  invitedByName: string;
  tripName: string;
  invitationUrl: string;
  temporaryPassword?: string | null;
  expiresAt?: string | null;
}> {}
