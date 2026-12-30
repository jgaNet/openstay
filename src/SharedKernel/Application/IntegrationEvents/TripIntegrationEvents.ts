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

/**
 * Every step of a visit's guide was said by the server's voice (the guide-voice-ready storm, ADR 241): Trips tells the member who wrote
 * or revised it, for Notifications to say. `id` is this telling's, once; `accountId` the member; `tripId`, `visitId` and `guideId` the
 * guide's place; `title` the guide's as it reads; `steps` how many of its steps the voice tells; `guideUrl` the page where it plays.
 */
export class VisitGuideVoicedIntegrationEvent extends IntegrationEvent<{
  id: string;
  accountId: string;
  tripId: string;
  visitId: string;
  guideId: string;
  title: string;
  steps: number;
  guideUrl: string;
}> {}
