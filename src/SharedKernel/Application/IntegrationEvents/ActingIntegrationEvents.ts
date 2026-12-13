import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * An administrator of Port Ouvert started acting as an account (ADR 125): from `startedAt` until `endsAt` (ISO 8601 instants, an hour
 * apart), for `reason`, as they gave it. Published by Accounts for Notifications, which emails the account, in its language, that an
 * administrator of Port Ouvert acts on it, until when and why. `id` is the id of the acting session, born in Accounts when it starts;
 * Notifications builds its notice on it, so a redelivered event sends no second email. `accountId` is the account acted as. The
 * administrator is not named: Port Ouvert acts, as for its other decisions.
 */
export class AdministratorActingStartedIntegrationEvent extends IntegrationEvent<{
  id: string;
  accountId: string;
  reason: string;
  startedAt: string;
  endsAt: string;
}> {}
