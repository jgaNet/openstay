import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * Published by Accounts when an account closes: its email and password are gone, its listings are archived and its
 * favourites forgotten by Listings, and its holds released by Booking, and its contact is never shown again (docs/adr/0051).
 */
export class AccountClosedIntegrationEvent extends IntegrationEvent<{ accountId: string }> {}
