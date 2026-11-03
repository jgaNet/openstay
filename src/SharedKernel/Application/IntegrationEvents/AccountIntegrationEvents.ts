import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * An account closed: its email and password are gone, and no one may sign in to it again. Accounts publishes it (feature 50); the
 * contexts that hold something of the account forget it, each in its own words: Listings archives its listings and forgets its
 * favourites, Booking releases its holds.
 */
export interface AccountClosedPayload {
  accountId: string;
}

export class AccountClosedIntegrationEvent extends IntegrationEvent<AccountClosedPayload> {}
