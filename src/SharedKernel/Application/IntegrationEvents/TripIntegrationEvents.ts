import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * A member of a trip invited a companion by email (ADR 237). Published by Trips in its own words, for Accounts, which makes an
 * account with a temporary password for an address that has none and announces the invitation for Notifications to send. `id` is
 * the invitation's, made by the Trip aggregate; `email` the address invited; `invitedBy` the member's account and `invitedByName` the name the trip shows for them, which the email says; `tripId` and
 * `tripName` the trip as it was named then; `invitationUrl` the link that joins it (ADR 179).
 */
export class CompanionInvitedIntegrationEvent extends IntegrationEvent<{
  id: string;
  tripId: string;
  tripName: string;
  email: string;
  invitedBy: string;
  invitedByName: string;
  invitationUrl: string;
}> {}
